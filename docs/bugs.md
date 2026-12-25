# Bug list

Open bugs and notes. Each of the current ones needs an example or a decision before it can be fixed.
Remove an entry once it is fixed (with a CHANGELOG entry) and update the docs where noted. The numbers aren't used again: comments and specs refer to fixed entries as "bugs.md #N"; their text is in the git history of this file.

Severity: 🔴 high (data loss / security / feature unusable), 🟠 medium (wrong behaviour), 🟡 low (cosmetic / cleanup)


## 30. 🟠 Job CCSID from extended source processing has no effect
* **Note:** "Job CCSID wird nicht vom ESP übernommen"
* **Current:** `JOB_CCSID` is set as a step property in the default ESP block ([OBIConfiguration.ts](../src/webview/controller/OBIConfiguration.ts)), but no command of the project template uses `$(JOB_CCSID)`, so the value changes nothing.
* **Expected:** clarify which command should use it (e.g. `CHGJOB CCSID(...)` before the compile), then add it to the template.

## 31. 🟠 Dependency: wrong order with copybooks
* **Note:** "Dependency: falsche Reihenfolge bei Copybook"
* **Current:** not reproduced. The order is computed in [dependency.ts](../src/extension/obi/compile_list/modules/dependency.ts) and covered by `DependencyOrder.test.ts`; none of those cases shows a wrong order.
* **Expected:** needs an example `dependency.json` with the expected and the actual order.

## 33. 🟡 File hash on the client
* **Note:** "Update File HASH on Client side -> sed back!"
* **Current:** hashes are computed locally, and written to `object-builds.json` after a successful build.
* **Expected:** clarify what should be sent back to the IBM i, and why.

## 34. 🟡 i-Releaser backup contains objects that aren't deployed
* **Note:** "Backup hat objekte die gar nicht in die Lib deployed werden"
* **Current:** belongs to the i-Releaser project, not to this extension.
