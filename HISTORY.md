# Recovered release history

The oldest available source package is 0.1.0. Thirteen distinct archives survived. Each tag reproduces the files in one archive under the original `work/` directory. Version gaps reflect missing archives. We have no original sequence of day-to-day Git commits. Commit times record the recovery and the author is a neutral project identity.

The `main` branch pairs the latest Chrome source (0.6.2) with the last archived Safari source (0.6.1). Its layout and English documentation were prepared for review. The release code itself is unchanged.

| Tag | Files | What to look for |
| --- | ---: | --- |
| `v0.1.0` | 17 | First paged reader and thumbnail navigation |
| `v0.2.1` | 23 | Chapter index and original controls in an overlay |
| `v0.3.0` | 29 | On-page composer and local follow-up notes |
| `v0.3.1` | 30 | Follow-up and content handling refinements |
| `v0.4.2` | 38 | Native conversation branches and note reader |
| `v0.4.3` | 38 | Branch linking refinements |
| `v0.5.0` | 44 | Wide-screen reading and separate reading positions |
| `v0.5.1` | 45 | Navigation and position restoration refinements |
| `v0.5.2` | 45 | Multi-page reader refinements |
| `v0.5.3` | 57 | First recovered Safari build and structured notes |
| `v0.6.0` | 60 | Floating notes and page-level actions |
| `v0.6.1` | 60 | Last archived Safari build |
| `v0.6.2` | 64 | Chrome toolbar, preview gestures and pagination |

## Inspect a release

Use a separate directory for an older release so that it does not replace your current working tree.

```powershell
git tag --list --sort=version:refname
git worktree add --detach ..\Yedu-archive-061 v0.6.1
git diff --stat v0.6.1 v0.6.2 -- work
```

## Source archive fingerprints

These SHA-256 values identify the original local ZIP files. ZIP metadata can differ between archivers. File contents were also compared byte for byte with the corresponding Git trees. The separately packaged downloads have [their own checksums](downloads/SHA256SUMS.txt).

| Tag | SHA-256 of the source archive |
| --- | --- |
| `v0.1.0` | `bba4ba106245985148eb951d482f6c4f07e4844c5f33f5ce94e330a0db1aef07` |
| `v0.2.1` | `7f5b353c3439ef1eeb5c87b035a92d76dbeaf82b714c59554790b6faea7e9048` |
| `v0.3.0` | `ba28f0c47206a2bc6c9603d7c954b7b9e252de02eb56a7a49916afe9967bbfe1` |
| `v0.3.1` | `ed658af42628c34da5ccf96eac07dfd4d6e699afa05f230d89327e9b4282c481` |
| `v0.4.2` | `79b6f184cd28b8db144f3985e2f3da59b16ee99a482972d4c38c515ea0cad47e` |
| `v0.4.3` | `d04fa5a35cfb0a2729c8fd4c74c4c2fb0189bd035877f8a6e4f3ed665b084608` |
| `v0.5.0` | `f7c977e20a084acccd087bcc3e55dc4dc534935dc1658584267fe9582b1ba708` |
| `v0.5.1` | `db2db531a3041819dfb93084582c36b04bbcc491dd9fdca3f18d47be11dcf3fd` |
| `v0.5.2` | `f6626d45c8b02622377772eec4924413fe9bde5e9fb5a2d3109d0528afb083ec` |
| `v0.5.3` | `7ab2f8bdeb7aebbdb103dc10a308aaea2fed7f5753bc1d1d57fd88291bc2c586` |
| `v0.6.0` | `7b88bb72e83be952c63400f992a1abd70180460913bd7631ce39923d5aada596` |
| `v0.6.1` | `3748541b6491b479b3e326c6a015f838b4dfa0303e623f2364a16f87e5e93020` |
| `v0.6.2` | `7872e0643d3e518d8311e45af63c474c369b39b78df04ae980a65d458f207090` |
