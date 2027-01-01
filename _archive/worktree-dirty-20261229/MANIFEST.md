# Worktree dirty-changes archive 2026-12-29

Scope: worktrees whose commits are already ancestors of origin/main but whose working tree still had local edits.
Each tree gets tracked.patch (binary-capable) + untracked.txt (+ copied code files under untracked/).
verify = `git apply --check --reverse <patch>` against the original dirty tree.

| tree | tracked | patch bytes | untracked | copied | verify |
|---|---|---|---|---|---|
| pg-t12-impl | 25 | 139989 | 1 | 1 | OK |
| pg-t14-impl | 9 | 176167 | 1 | 1 | OK |
| pg-t16-impl | 11 | 57707 | 1 | 1 | OK |
| pg-t18-impl | 13 | 54748 | 1 | 1 | OK |
| pg-t19-impl | 10 | 20710 | 2 | 2 | OK |
| pg-t25-impl | 4 | 7735 | 0 | 0 | OK |
| pg-t28-impl | 17 | 73893 | 1 | 1 | OK |
| pg-t28-review-baiyan | 17 | 650230 | 1 | 1 | OK |
| pg-t31-impl | 5 | 44142 | 1 | 1 | OK |
| pg-t32-impl | 42 | 142508 | 4 | 4 | OK |
| pg-t33-impl | 43 | 150353 | 2 | 2 | OK |
| pg-t34-impl | 1 | 543 | 2 | 2 | OK |
| pg-t34-review-baiyan | 1 | 543 | 2 | 2 | OK |
| pg-t35-impl | 2 | 1681 | 0 | 0 | OK |
| pg-t35-review-baiyan | 2 | 1681 | 0 | 0 | OK |
| pg-t36-impl | 1 | 81920 | 0 | 0 | OK |
| pg-ux-closeout | 4 | 24856 | 0 | 0 | OK |
| pg-v1.6.2-preflight | 0 | 0 | 25 | 25 | no-patch |
| pg-v1.6.2-release | 1 | 2932 | 0 | 0 | OK |
| pg-v1.6.4-t87 | 2 | 3579 | 0 | 0 | OK |
| pg-v2-assets | 0 | 0 | 28 | 0 | no-patch |
| pg-v2-p6 | 1 | 12705 | 0 | 0 | OK |
| pg-v2-shotfix | 3 | 4877 | 0 | 0 | OK |