# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                                                 |
| -------------------------- | -------------------- | ----------------------------------------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue                                 |
| `needs-info`               | `needs-info`         | Blocked on an answer — the reporter's, or for a ticket the maintainer's |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent                                 |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation                                           |
| `wontfix`                  | `wontfix`            | Will not be actioned                                                    |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

Edit the "Label in our tracker" column to match whatever vocabulary you actually use.

## Security priority labels

Every open issue labelled `security` also carries exactly one priority label. This applies in
both `ledewire/ledewire-js-sdk` and `ledewire/api`, which share the label set.

| Label | Meaning                             |
| ----- | ----------------------------------- |
| `p1`  | Critical/Urgent Response            |
| `p2`  | High Priority, But Not Catastrophic |
| `p3`  | Moderate to Low Impact              |
| `p4`  | Extremely low-impact                |

- Apply the priority in the same edit that applies `security`, whether at filing or at triage.
  A security issue with no priority is untriaged.
- A child ticket's priority is at least that of the issue it fixes.
- Priority is not severity: `p*` is response order, not impact if exploited.
- Issues in this repo are public. Keep exploit detail in `ledewire/api` and link to it.
