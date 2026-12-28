# Phase 2: Node Platform & Package Manager Specification

> For current package format, supported activation and deployment limits, see the [Core integration guide](CORE-INTEGRATION.md). The design notes below include planned features.


The Node Platform and Package Manager govern how code units (engines, tools, skills, agents) are safely validated, unpacked, and executed on a sovereign AEGIS node.

---

## 1. The `.aeg` Package Format

Each .aeg archive contains a signed manifest.json with metadata, permissions and file hashes. Development configurations can permit local unsigned packages. The archive also contains compiled code or assets for its package type.

---

## 2. Verification

The manager verifies the signed manifest with a configured public key, checks files and compatibility, and applies allowedPackagePermissions when configured. These checks do not isolate installed code.

## 3. Proposed sandboxed installation

This proposal describes a future sandbox. Current installations use workspace/engines and workspace/extensions as described in the integration guide.
```
/workspace/packages/
  └── [package-id]/
        ├── manifest.json
        ├── signature.sig
        └── dist/
```
The runtime uses module virtualization to restrict sandboxed packages from importing unauthorized system modules, accessing directories outside their workspace boundary, or spawning arbitrary subprocesses.
