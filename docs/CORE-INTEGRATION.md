# Aegis Core integration guide for phases 11–13

These changes are for the test branch. They do not deploy a desktop application, connect the commercial website, or change existing installations.

## Phase 11 · Operating a separate workspace

Set both AEGIS_WORKSPACE_ROOT and AEGIS_CONFIG_PATH to absolute, per-installation paths before starting any process. Use a separate configuration directory for each workspace. Its package database and recovery journals live beside runtime.json in package-manager/. Do not share that folder across editions or accounts. Run one package writer at a time. A second process must not attempt startup recovery during a transaction.

The CLI now respects both overrides instead of always using the checkout. Before switching an older installation, compare its legacy package database under packages/aegis-runtime/src/config with the selected configuration. Back both up and reinstall verified packages where needed. There is no implicit database merge. Legacy non-engine packages in the engine directory require removal and reinstallation for their new location. Previously installed, unindexed unsigned packages may need reinstalling before integrity verification succeeds.

Recovery preserves unmanaged registry entries. If a database or journal is unreadable, stop, retain a copy, and restore a known-good backup. Do not delete the database to clear the error.

## Phase 12 · Client contract

The local runtime keeps its existing /api routes. The packaged engine and developer server share one implementation. V1 binds to loopback and retains the existing host, origin and optional bearer token checks. Configure an API token for a managed installation. Each client controls the same active conversation and the runtime still handles one turn at a time.

~~~ts
import {CoreClient} from '@aegis/sdk/dist/client/CoreClient.js';
const client = new CoreClient({port:3005, token});
const info = await client.runtime.describe();
const sessions = await client.memory.getSessions();
for await (const event of client.agent.sendMessage('Hello', {signal})) {
  console.log(event.event, event.data);
}
~~~

V1 supports GET for info, health, models, providers, sessions, sessions/active and capabilities. POST supports sessions/checkout, chat, capabilities/add and capabilities/remove. Chat streams server-sent events. HTTP failures include status codes. Canceling a chat closes the stream. Shutdown and administrative routes are excluded from v1.

Use localServices from @aegis/sdk/dist/client/LocalServices.js only inside a trusted Node host. Supply absolute paths to the bundled CLI JavaScript entry, workspace and configuration. The bridge uses the host Node executable with argument arrays. It supplies devices.list(), packages.list/install/update/verify/remove and training.list/start. Discovery must be running for devices. Training requires the existing optional ML dependencies and a single session ID. Do not expose this bridge to arbitrary web content.

## Phase 13 · Packages

The builder and installer use an internal manifest.json in a ZIP archive with the .aeg extension. The manifest includes id, name, version, type, dependencies, permissions, checksums.files, checksums.manifest and signature. Use the existing DistributionBuilder to generate signatures. The platform generates engine.json on engine installation. No separate signature file or sidecar is required. Use Python 3.9+ for extraction, including the bundled Windows interpreter. Archives are limited to 20,000 entries and 16 GiB uncompressed.

For a managed deployment set requireSignature to true in runtime.json, pin the publisher public key with AEGIS_PUBLIC_KEY_PATH and set allowedPackagePermissions to the allowed string array. Developer configurations can opt into unsigned local files. Package metadata checks do not sandbox code. Only activate extensions from publishers you trust.

~~~powershell
aegis install "C:\Downloads\sample-words.aeg"
aegis list --json
aegis verify sample-words
~~~

Engines use the selected engines directory. Other types use extensions under the workspace. A tool includes tool.json and index.js with a default export exposing actions. Skills and plugins include skill.json or plugin.json and a JavaScript entry. The metadata name must match the package ID and versions must agree. Keep declared permissions consistent with permissions.json. Existing built-ins take precedence.

Use client.capabilities.list(), then client.capabilities.activate('tool', 'sample-words') after user approval. Before an update or removal call client.capabilities.deactivate('tool', 'sample-words') to unload live code. The same calls accept skill or plugin. Use aegis remove sample-words to uninstall.

Theme, Workflow, Knowledge, Adapter, Connector and Widget are additional package types. These and other asset types have separate storage, verification and removal. Rendering themes or widgets and running workflows require their consuming applications. Installing a Runtime package does not overwrite a running runtime.

The HTTP repository adapter requires HTTPS except on loopback, a pinned key, and signed artifacts. For base URL https://example.org/catalog/ serve an array of manifests at index.json, the current manifest at <id>/manifest.json and the archive at <id>-<version>.aeg. Redirects are refused. Use aegis repository add <id> http <url>, aegis install <packageId> --repo <id>, then aegis update <packageId>. The commercial marketplace, billing, seller trust management, Git transport and automatic bundle orchestration are separate work.
