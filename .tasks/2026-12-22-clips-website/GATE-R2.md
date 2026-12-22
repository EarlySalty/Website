# Gate round 2: sweep record

Verdict: BLOCK, one finding, no defect in the branch code. Findings 1 and 3 of round 1 confirmed fixed.

| Finding | Cause | Class |
|---|---|---|
| UI change without a visual check, `git rev-parse HEAD` failed | untested | a cleanup trap signals the whole process group including its caller |

Mechanism: the catalogue start command used `trap 'kill 0'`. Stopping the preview after the product walk
sent SIGTERM to the bridge and to the `git` child it was running. Reproduced: with the old trap the
parent process receives the signal, with `kill $(jobs -p)` it does not, and no child is left over.

Sweep: pattern `kill 0` over `claude-config/tools/sichtpruefung` (json, mjs, md): 2 members, both in target
`website-mitglieder` (`server_von_hand`, `produkt.server`), both fixed. The same pattern over the branch
diff: see the command below, 0 members in code.

    git diff origin/main...HEAD -- . ':!.tasks' | grep -nE '^\+.*kill +(-- +)?-?0'

A test in `test-bruecke.mjs` rejects every catalogue command that signals its own group.
