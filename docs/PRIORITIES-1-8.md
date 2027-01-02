# Product controls in Aegis and Desktop

This implementation is on the test branch. Use Commands → Terminal in Desktop to reach its matching installation and workspace. Source checkout commands do not update a separate installed app.

| Priority | Implementation |
|---|---|
| 1 | Main/test channels, build identity, checksum verification, cached installer history and rollback |
| 2 | Workspace, Core, discovery, pairing, network profile and local model diagnostics |
| 3 | Dispatched deadlines, terminal cancellation, late-result protection and approved text-free retries |
| 4 | Local model inventory and approved worker model/capability reporting |
| 5 | Persistent workflow registration, background runner, Windows login startup and missed-run policies |
| 6 | Encrypted portable backups, restore, plain export, retention preview, note editing and encrypted search index |
| 7 | Package preflight, existing signature/dependency checks and previous-version rollback |
| 8 | Administrator ownership, device-bound approvals, role checks and existing website login integration |

## Updates

~~~powershell
aegis product channel test
aegis update --status
aegis update --check
aegis update --check --channel main
aegis update --check --file C:\Downloads\setup.exe
~~~

Stop work and Core services, close discovery and close Desktop before installing from a separate terminal.

~~~powershell
aegis update
aegis update --rollback
~~~

Remote checks read the checksum and available metadata. Local checks verify the installer against its adjacent .sha256. Installation verifies the full file. New builders embed version/commit/channel information and generate .exe.json and .exe.sha256 files. Legacy build identity may be unknown.

Rollback requires a previous successfully installed cached version. A failed update attempts that version when available. The installer also restores files if its installation transaction fails. Workspace data stays separate from application rollback.

Desktop hands installation to command review. Close Desktop before running installation externally. The setup wizard supplies progress. Opening Updates does not start a download or installation.

## Diagnostics and task reliability

~~~powershell
aegis product diagnose
aegis product models
aegis task run WORKER_ID capabilities
aegis task run WORKER_ID resources --timeout 20
aegis task status
aegis task list
aegis task retry-check JOB_ID
~~~

Approve the capability request on the worker. It reports local Ollama model names, inference policy and slots. Peer generation currently supports Qwen 2.5 0.5B and SmolLM2 135M. Refresh capabilities after changing models or limits.

Timeout accepts 5–300 seconds after dispatch. Transport/model limits can end work sooner. Queue timing still uses --delay and --within. Cancellation releases the outgoing slot and ignores late results. Cancelling work on the remote machine depends on connectivity.

Retry-check creates a new approval request on the original worker for resources, monitoring or capabilities. It never replays text or model prompts. Diagnostics do not change firewall rules.

## Persistent workflows

~~~powershell
aegis workflow create atlas digest --template brief --trigger interval --minutes 60 --auto
aegis workflow missed atlas digest once
aegis workflow service enable atlas
aegis workflow service start
aegis workflow service status
aegis workflow service startup on
~~~

The runner checks registered projects every 15 seconds. Only existing local typed workflow steps run. Approval-required workflows still wait. Once runs one catch-up check. Skip discards overdue intervals.

~~~powershell
aegis workflow missed atlas digest skip
aegis workflow service disable atlas
aegis workflow service stop
aegis workflow service startup off
~~~

Registrations survive restarts. Optional Windows login startup runs hidden in the signed-in user's session. Stop unregisters all projects and exits within one polling interval. Disable one project to retain the others. Startup and background execution are opt-in.

## Memory

~~~powershell
aegis project index atlas
aegis project search atlas launch
aegis project retention atlas --days 90
aegis project retention atlas --days 90 --apply
aegis project export atlas C:\Backups\atlas-notes.json
aegis project backup atlas C:\Backups\atlas.aeg-backup
aegis project restore atlas-restored C:\Backups\atlas.aeg-backup
~~~

CLI backup/restore reads AEGIS_BACKUP_PASSWORD. Prefer Desktop's password field and file picker to avoid shell history. Use at least 12 characters. Restore requires an empty project, and restored workflows are paused and require approval. Plain JSON export is unencrypted.

The encrypted index holds up to 20,000 terms. Edits fall back to full retrieval until reindexing. Retention defaults to preview. Applying it removes saved copies and derived report history, preserving original documents.

Vault and website session keys live in the Windows user profile. Protect them separately. Per-user encryption does not isolate data from programs running with the same Windows user permissions.

## Packages

~~~powershell
aegis extensions inspect C:\Downloads\publisher-package.aeg
aegis extensions install C:\Downloads\publisher-package.aeg
aegis extensions list
aegis extensions verify PACKAGE_ID
aegis extensions rollback PACKAGE_ID
aegis extensions remove PACKAGE_ID
~~~

Preflight checks compatibility, dependencies, integrity, signatures and permission policy. Existing signature requirements remain active. Desktop installs the exact archive it reviewed by SHA-256. Rollback reinstalls a previously saved version.

Packages use separate directories. They do not run inside an operating-system sandbox. Install trusted code. The Marketplace panel manages local packages. Purchasing and seller onboarding remain website features.

## Accounts

| Role | Access |
|---|---|
| Administrator | Product administration and issuing local device approval files |
| Operator | Chat, memory, tasks, workflows, devices, packages and updates |
| Organizer | Chat, memory, tasks, workflows and devices |
| Client | Chat, memory and approved task submission |

Existing unmanaged workspaces retain their behavior. Account configuration enables role checks in the CLI, Desktop bridge, project automation and LAN control path. Desktop disables unavailable controls.

Use Account → Sign in with the email/password approved on the existing Aegis website. The Firebase integration checks the active profile and approved node request. It does not create or migrate accounts. Legacy users should complete their first website sign-in.

~~~powershell
aegis account login operator@example.com
aegis account status
aegis account refresh
aegis account logout
~~~

CLI login reads AEGIS_ACCOUNT_PASSWORD. Desktop clears its password field after the request. Passwords are not saved. Refresh credentials are encrypted locally. Cached access lasts up to one hour. Refresh rechecks approval and disables access when approval ends.

Supported website roles are explicitly mapped. Unknown roles receive a mapping error. The integration follows the Firebase Auth REST interface at https://firebase.google.com/docs/reference/rest/auth.

For offline approval, initialize the administrator and export its public key.

~~~powershell
aegis account init Gokul
aegis account issuer C:\Approvals\issuer.pem
~~~

On the other PC, get its application device ID and provision that key.

~~~powershell
aegis account device
aegis account trust C:\Approvals\issuer.pem
~~~

On the administrator PC, issue a role for that device.

~~~powershell
aegis account issue ClientName DEVICE_ID C:\Approvals\client.json --role client --days 30
~~~

On the client PC, import the approval.

~~~powershell
aegis account import C:\Approvals\client.json
aegis account status
~~~

Application device IDs differ from LAN node IDs. Offline approvals expire and can be replaced with new roles. They do not provide immediate remote revocation. The private authority key stays in the administrator profile.

## Verification scope

Focused tests cover updates, diagnostics, deadlines, capabilities, persistent workflows, backups, retention, package rollback, roles and website session behavior. Desktop tests cover forms, note editing, package review and backend enforcement. Two local workers exercise pairing and communication.

A physical two-laptop run, real website login and a full Windows login/reboot cycle remain release acceptance tests. Local development does not replace the current production installation or enable its startup settings.
