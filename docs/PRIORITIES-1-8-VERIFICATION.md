# Local installer verification for priorities 1–8

Verified on Windows using separate QA installations under the checkout's ignored scratch directory.

**Application source commit** — 3eece837bf28cd0fbe3f596e65805df5d2494584, test branch.

## Results

| Check | Result |
|---|---|
| Complete regression suite | 26 projects checked with zero failed checks, including the new account and website fixtures |
| Desktop UI and bridge | Passed diagnostics, channels, package review, password clearing, note editing and backend role refusal |
| Native Desktop | Release build, three Rust tests and the installed hidden self-test passed |
| Both installer archives | CRC, SHA-256, build identity and expected module bytes verified |
| Payload privacy | No development workspace, sessions, private keys or model weights included |
| Fresh Core and Desktop installations | Both completed successfully with PATH and shortcut registration disabled |
| Installed CLI inventory | Both expose 377 command paths |
| Installed memory and workflows | Explicit recall, search indexing and local workflow reports passed |
| Encrypted portable backups | Both installations backed up and restored test notes successfully |
| Background workflow execution | Both installed runners started, reported status and stopped successfully |
| Real Windows startup command | Generated VBScript launched the hidden runner from a redirected QA startup folder; registration was removed afterward |
| Communication between installed copies | Pairing, approved word count, two-document analysis, monitoring, capability reporting, deadline cancellation and approved retry passed over loopback |
| Signed .aeg lifecycle | Both passed review, signed installation, version replacement, verified rollback and removal using a temporary test publisher |
| Real application update | Both CLI updaters ran the installer, passed the CLI health check and recorded successful update history |
| Data preservation during updates | Project vault files remained byte-for-byte identical |
| Cleanup | QA background runners stopped and redirected startup registrations removed |

Application rollback on an installer/health failure is covered by controlled fixture tests, including a successful cached restore and a failed restore. The real installer test applies the same build over its existing QA installation. It does not deliberately corrupt a running production installation.

Website login, encrypted refresh storage, disabled-account handling and role refresh are covered by simulated Firebase responses. No production credentials, account records, approval emails or website deployment were used or changed.

## Installer files

Local artifacts are in scratch/priorities18/installers.

| File | Bytes | SHA-256 |
|---|---:|---|
| setup.exe | 97160704 | 5ea5a21a7657930beb1f9b179e9323e0e5d22591091b1b5b6652c5a31bf41017 |
| Aegis-Desktop-Setup-x64.exe | 97794048 | dce3a559db62d6317915cd1d6ba3dbd496c4357e3e4958ff0ca4c247d1c9318f |

Each has an adjacent .sha256 and .json build manifest. They were built from the recorded source commit. Release copies are available under the release directory on the test branch.

## Acceptance still to run

- A physical two-laptop LAN test, including real firewall and Wi-Fi behavior.
- Sign-in using a real administrator-approved website account.
- A complete Windows logout/login or reboot cycle. The actual startup script itself passed locally.

Tests used explicit QA workspace/config paths and separate key directories. Windows startup registration was redirected to the scratch folder. PATH and desktop shortcuts were not registered by either test installation. The existing installed environment was not replaced.
