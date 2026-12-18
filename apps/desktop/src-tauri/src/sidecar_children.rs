//! On macOS, the sidecar's own children die with it (#893, ADR-0175 §2).
//!
//! `kill_sidecar` ends the sidecar with SIGKILL, which runs none of its
//! shutdown, so a `codex app-server` it started would outlive it: one waiting
//! on macOS's keychain prompt has no bound and would wait forever. So the
//! shell stops the sidecar first (SIGSTOP: it can start nothing more), kills
//! each child and the process group it leads (the sidecar starts each `codex`
//! in its own group, so a wrapper's child goes too), then the sidecar.
//! Windows needs none of this (the Job Object, ADR-0072, takes the whole
//! tree), and Linux has no Keychain home, so every read there ends itself
//! within its 30-second bound.

use libc::{c_int, c_void, pid_t};

/// Who a pid is: its start time. A pid outlives its process once reaped, and
/// the kernel may hand it to another, but never with the same start.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Identity {
    start_sec: u64,
    start_usec: u64,
}

/// `pid`'s identity, if it is a live child of this process.
pub fn identity(pid: u32) -> Option<Identity> {
    // SAFETY: proc_bsdinfo is plain old data; zeroed is a valid value.
    let mut info: libc::proc_bsdinfo = unsafe { std::mem::zeroed() };
    let size = std::mem::size_of::<libc::proc_bsdinfo>() as c_int;
    // SAFETY: the buffer is `size` writable bytes of proc_bsdinfo, which is
    // what PROC_PIDTBSDINFO fills.
    let n = unsafe {
        libc::proc_pidinfo(
            pid as c_int,
            libc::PROC_PIDTBSDINFO,
            0,
            &mut info as *mut libc::proc_bsdinfo as *mut c_void,
            size,
        )
    };
    // SAFETY: getpid(2) cannot fail.
    let me = unsafe { libc::getpid() } as u32;
    (n == size && info.pbi_ppid == me).then_some(Identity {
        start_sec: info.pbi_start_tvsec,
        start_usec: info.pbi_start_tvusec,
    })
}

/// The pids of `parent`'s live children, as the kernel lists them now.
pub fn children(parent: u32) -> Vec<pid_t> {
    // A sidecar has one `codex` per Codex home at most; 256 is far above any
    // real count.
    let mut pids = [0 as pid_t; 256];
    let size = std::mem::size_of_val(&pids) as c_int;
    // SAFETY: the buffer is `size` bytes of writable pid_t, which is what
    // proc_listchildpids writes into; it never writes past `size`.
    let n = unsafe {
        libc::proc_listchildpids(parent as pid_t, pids.as_mut_ptr() as *mut c_void, size)
    };
    if n <= 0 {
        return Vec::new();
    }
    // Its return has been a count in some releases and a byte length in
    // others: the zeroed buffer's nonzero entries are the answer either way.
    pids.into_iter().filter(|&pid| pid > 0).collect()
}

/// Stop `parent`, so it starts no child after the list is taken, then SIGKILL
/// each child and the group it leads. The caller kills `parent` after. Best
/// effort: a child that already exited is no failure. Nothing is signalled
/// unless `parent` is still the process `expected` names: once reaped, its
/// pid may be another's. Checked again once stopped, so a pid reused between
/// the check and the stop is let go at once, its children untouched. Returns
/// whether it acted.
pub fn stop_and_kill_children(parent: u32, expected: Identity) -> bool {
    if identity(parent) != Some(expected) {
        return false;
    }
    // SAFETY: kill(2) with a valid signal; a stopped process still takes the
    // SIGKILL its caller sends next.
    unsafe {
        libc::kill(parent as pid_t, libc::SIGSTOP);
    }
    if identity(parent) != Some(expected) {
        // SAFETY: kill(2) with a valid signal, undoing the stop above.
        unsafe {
            libc::kill(parent as pid_t, libc::SIGCONT);
        }
        return false;
    }
    for pid in children(parent) {
        // SAFETY: kill(2) and killpg(2) with a pid the kernel just listed and
        // a valid signal. A group id is a leader's pid and is not reused
        // while the group lives, so killpg reaches only the group this child
        // leads, if it leads one yet (ESRCH otherwise).
        unsafe {
            libc::killpg(pid, libc::SIGKILL);
            libc::kill(pid, libc::SIGKILL);
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::process::{Command, Stdio};

    fn alive(pid: pid_t) -> bool {
        // SAFETY: signal 0 only checks that the pid exists.
        unsafe { libc::kill(pid, 0) == 0 }
    }

    // A shell standing in for the sidecar. `script` prints one pid per line
    // to wait on, then waits.
    fn parent_with(script: &str, lines: usize) -> (std::process::Child, Vec<pid_t>) {
        let mut parent = Command::new("/bin/sh")
            .args(["-c", script])
            .stdout(Stdio::piped())
            .spawn()
            .expect("spawn /bin/sh");
        let mut out = BufReader::new(parent.stdout.take().unwrap());
        let mut pids = Vec::new();
        for _ in 0..lines {
            let mut line = String::new();
            out.read_line(&mut line).unwrap();
            pids.push(line.trim().parse().unwrap());
        }
        (parent, pids)
    }

    // Kills `parent` as kill_sidecar does, and reaps it.
    fn kill_like_quit(mut parent: std::process::Child) {
        let me = identity(parent.id()).expect("a live child has an identity");
        assert!(stop_and_kill_children(parent.id(), me));
        parent.kill().unwrap();
        parent.wait().unwrap();
    }

    // Polls until `pid` is gone (reaped by init once orphaned): an outcome.
    // The deadline only turns a regression into a failure that kills what it
    // left, rather than a hang.
    fn until_gone(pid: pid_t) {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);
        while alive(pid) {
            if std::time::Instant::now() > deadline {
                // SAFETY: kill(2) on the test's own leftover, a valid signal.
                unsafe {
                    libc::kill(pid, libc::SIGKILL);
                }
                panic!("pid {pid} outlived the kill");
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
    }

    #[test]
    fn a_parents_child_is_listed_and_killed() {
        // One child standing in for a waiting `codex`.
        let (parent, pids) = parent_with("sleep 300 & echo $!; wait", 1);
        assert!(children(parent.id()).contains(&pids[0]));
        kill_like_quit(parent);
        until_gone(pids[0]);
    }

    #[test]
    fn a_child_leading_its_own_group_takes_its_group_with_it() {
        // A child that leads its own process group, as the sidecar starts
        // each `codex`, with a grandchild in that group standing in for what
        // a wrapper started. Perl's setpgrp makes the group; it ships with
        // macOS.
        let (parent, pids) = parent_with(
            "perl -e 'setpgrp(0,0); my $k = fork(); if ($k == 0) { exec \"sleep\", \"300\" } print \"$$\\n$k\\n\"; $| = 1; waitpid($k, 0)' & wait",
            2,
        );
        let (child, grandchild) = (pids[0], pids[1]);
        assert!(children(parent.id()).contains(&child));
        assert!(!children(parent.id()).contains(&grandchild));
        kill_like_quit(parent);
        until_gone(child);
        until_gone(grandchild);
    }

    #[test]
    fn another_identity_is_never_signalled() {
        let (mut parent, pids) = parent_with("sleep 300 & echo $!; wait", 1);
        let me = identity(parent.id()).unwrap();
        let other = Identity {
            start_sec: me.start_sec,
            start_usec: me.start_usec + 1,
        };
        assert!(!stop_and_kill_children(parent.id(), other));
        assert!(alive(pids[0]));
        // Not this process's child: no identity, so nothing is signalled.
        assert_eq!(identity(1), None);
        // Reaped: its pid names no child of ours.
        let id = parent.id();
        kill_like_quit_parent_only(&mut parent);
        assert!(!stop_and_kill_children(id, me));
        // SAFETY: kill(2) on the test's own leftover, a valid signal.
        unsafe {
            libc::kill(pids[0], libc::SIGKILL);
        }
        until_gone(pids[0]);
    }

    fn kill_like_quit_parent_only(parent: &mut std::process::Child) {
        parent.kill().unwrap();
        parent.wait().unwrap();
    }

    #[test]
    fn a_process_with_no_children_lists_none() {
        let mut lone = Command::new("/bin/sleep").arg("300").spawn().unwrap();
        assert!(children(lone.id()).is_empty());
        lone.kill().unwrap();
        lone.wait().unwrap();
    }
}
