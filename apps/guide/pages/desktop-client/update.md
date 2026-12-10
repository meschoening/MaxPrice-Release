# Update

On macOS and Windows, MaxPrice checks for a new version itself and asks before it installs one. On Linux, you install each new version's `.deb` yourself.

## When MaxPrice finds a new version

MaxPrice checks when it starts and about every six hours while it runs, even with its window closed. When it finds a new version:

- An **Update** button appears in the top bar, before **Filters**. In a narrow window it is its icon alone. Choose it for **Update available**, with **Later** and **Install and relaunch**. Nothing opens over the page by itself.
- The tray icon carries a dot, and the [Popout](tray.md#the-popout) shows **↑ Update available** with the version. Clicking that row opens the window with the offer open.

**Later** closes the offer and leaves the button, so you can come back to it.

**Install and relaunch** downloads the new version, installs it and starts MaxPrice again. Meanwhile the button reads **Updating…**. Your settings and [Local archive](../concepts/archive.md#the-local-archive) stay as they were. Nothing installs until you choose it.

## Check now

In Settings › **Updates**, choose **Check for updates**. It reads **You’re up to date.**, or offers **Update to** the new version, which installs it and restarts MaxPrice. After **Check failed — couldn’t reach the update channel.**, try again later.

## How each system installs it

<!-- platforms -->

### macOS

The update installs over the app in Applications, and MaxPrice reopens.

### Windows

MaxPrice closes, the installer runs, and MaxPrice reopens. The installer is not code-signed, so SmartScreen may show **Windows protected your PC** after MaxPrice has closed. Click **More info**, then **Run anyway**. If you choose **Don't run** instead, MaxPrice stays closed until you start it again, and the update is offered again later.

### Linux

The Desktop client doesn't update itself on Linux, and Settings › Updates says so. To update, download the new `MaxPrice_<version>_linux.deb` from the [releases page](https://github.com/meschoening/MaxPrice-Release/releases), quit MaxPrice and install it over the old one:

```sh
sudo apt install ./MaxPrice_*_linux.deb
```

Your settings and Local archive stay as they were.

<!-- /platforms -->

## With a Hub

A client and its [Hub](../concepts/hubs.md) must use the same version of the Hub protocol. Update the Hub and every client to the same release. Until they match, a client reads [**Hub version mismatch — update both apps; polling locally**](../concepts/hubs.md#versions) in Settings › Usage hub.

The Hub tray app has [its own updates](../hub-tray-app/update-and-quit.md), and the Headless Hub updates when you run [`maxprice-hub update`](../../../hub/README.md#maxprice-hub-update).
