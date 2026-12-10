# System architecture

Manifest graph generated from local apps, packages, engine wrappers and workspace engine package manifests. The diagram shows declared dependencies between canonical app and package paths. Dynamic loading and undeclared imports require separate source review.

```mermaid
flowchart LR
  p0["apps/aegis-boot"]
  p1["apps/aegis-builder"]
  p2["apps/aegis-cli"]
  p3["apps/terminal"]
  p4["packages/aegis-agent"]
  p5["packages/aegis-api"]
  p6["packages/aegis-builder"]
  p7["packages/aegis-collaboration"]
  p8["packages/aegis-collective-intelligence"]
  p9["packages/aegis-data"]
  p10["packages/aegis-distributed-inference"]
  p11["packages/aegis-distributed-intelligence"]
  p12["packages/aegis-distributed-learning"]
  p13["packages/aegis-federated-learning"]
  p14["packages/aegis-knowledge-sync"]
  p15["packages/aegis-memory"]
  p16["packages/aegis-node"]
  p17["packages/aegis-package-manager"]
  p18["packages/aegis-plugins"]
  p19["packages/aegis-providers"]
  p20["packages/aegis-runtime"]
  p21["packages/aegis-sdk"]
  p22["packages/aegis-skills"]
  p23["packages/aegis-swarm-learning"]
  p24["packages/aegis-tools"]
  p25["packages/aegis-training-engine"]
  p26["packages/aegis-unified-platform"]
  p0 --> p20
  p0 --> p21
  p1 --> p17
  p2 --> p17
  p2 --> p20
  p4 --> p15
  p4 --> p18
  p4 --> p19
  p4 --> p20
  p4 --> p21
  p4 --> p22
  p4 --> p24
  p5 --> p18
  p5 --> p19
  p5 --> p20
  p5 --> p21
  p5 --> p22
  p5 --> p24
  p6 --> p20
  p6 --> p21
  p7 --> p17
  p7 --> p20
  p7 --> p21
  p8 --> p7
  p8 --> p20
  p8 --> p21
  p9 --> p19
  p9 --> p20
  p9 --> p21
  p9 --> p22
  p9 --> p24
  p10 --> p20
  p10 --> p21
  p11 --> p21
  p12 --> p20
  p12 --> p21
  p13 --> p20
  p13 --> p21
  p14 --> p20
  p14 --> p21
  p15 --> p19
  p15 --> p20
  p15 --> p21
  p15 --> p22
  p15 --> p24
  p16 --> p17
  p16 --> p20
  p16 --> p21
  p17 --> p21
  p18 --> p19
  p18 --> p20
  p18 --> p24
  p19 --> p20
  p20 --> p21
  p22 --> p19
  p22 --> p20
  p22 --> p24
  p23 --> p20
  p23 --> p21
  p24 --> p20
  p25 --> p20
  p25 --> p21
  p26 --> p17
  p26 --> p20
  p26 --> p21
```

## Declared cycles

No cycles in the declared canonical workspace graph.

## Runtime paths

- The boot application starts the runtime daemon. The daemon calls the kernel bootloader. The bootloader establishes workspace configuration, canonical node identity, kernel DI and registries, then discovers and starts registered engines.
- The Agent, API and memory packages are installed through engine manifests. The terminal and CLI are separate applications. The terminal UI dependencies declared by the runtime are a package boundary issue even when a headless process never renders UI.
- The runtime contains event dispatch, peer discovery and connections, message envelopes and routing, task scheduling and worker recovery, and state storage and replication. The SDK owns shared contracts.
- The distributed intelligence package has a native C++ runtime and TypeScript adapter. Both package and workspace engine trees contain implementations and built artifacts. Package entry points and source imports must be distinguished when reproducing a test.
- The root package lists apps, packages and engines as npm workspaces. The installed workspace/engines tree is separate from that npm workspace declaration.
