import { membershipNameText, organizationLabelParts, type MembershipName } from "@maxprice/shared";
import { cn } from "@/lib/utils";

// A Membership's name in its two parts (`scopeMembershipName`): the
// Organization's label, then ` · Account` when the set spans Accounts. Two
// Memberships of one Organization differ only in the Account half (#619:
// "Northwind · Work" and "Northwind · Consulting"). A name that does not fit
// keeps its start and ends in an ellipsis, each part doing so (#872): beside
// an Account half the label, one run of text in `.mname-label`, gives way
// first, cut at its end down to a floor of a few characters, so its collision
// suffix goes before its plan word; the Account half stays whole as long as
// it can, then ends in its own ellipsis. Two Organizations on one plan word
// differ only in their labels' collision suffix ("Max plan · 1a2b3c4d" and
// "Max plan · 5e6f7a8b", `organizationLabelParts`), so alone the suffix stays
// whole while the label ellipsizes (#647); beside an Account half, which
// tells them apart too, it goes first. The title carries the full name
// (`title`, where the surface names it more fully than `name`).
export function MembershipNameView({
  name,
  className,
  title,
}: {
  name: MembershipName;
  className?: string;
  title?: string;
}): React.ReactElement {
  return (
    <span className={cn("mname", className)} title={title ?? membershipNameText(name)}>
      {name.account === null ? (
        <OrganizationLabelParts label={name.organization} />
      ) : (
        <>
          <span className="mname-label">{name.organization}</span>
          <span className="mname-sep"> · </span>
          <span className="mname-acct">
            <bdi>{name.account}</bdi>
          </span>
        </>
      )}
    </span>
  );
}

// A rendered Organization label as `.mname` children: the label, which
// ellipsizes first, then its collision suffix, if any (#647), never cut. For
// a surface that draws an Organization's label in its own element too, as
// Live's limit cards and board do.
export function OrganizationLabelParts({ label }: { label: string }): React.ReactElement {
  const parts = organizationLabelParts(label);
  return (
    <>
      <span className="mname-org">{parts.label}</span>
      {parts.suffix !== null ? <span className="mname-suffix">{` · ${parts.suffix}`}</span> : null}
    </>
  );
}
