# PRISMA for one computer

The desktop package uses the current Clarity browser application, a bundled API and its own PostgreSQL 17 cluster. It opens a private session for the person who launched it from their OS account. Installation and daily use use normal graphical controls. There is no remote or shared access mode.

## Install and reopen

- **Mac, macOS 13.5 or later.** Choose the Apple Silicon or Intel disk image. Open it and copy **PRISMA** to a folder your account owns. Open the copy. If macOS cannot verify the developer, select **Open Anyway** under **System Settings → Privacy & Security** after checking you received the expected file. [Apple's instructions](https://support.apple.com/102445)
- **Windows x64.** Open `PRISMA-Windows-x64.exe` from the agreed private delivery channel, finish setup, then use the PRISMA desktop or Start menu shortcut.

Close PRISMA through its sign-out action to shut down the private server and database. Closing the browser alone keeps PRISMA running. The icon reopens the browser when the app is already running. A Windows or macOS policy set by the computer's administrator can restrict private software installation.

Choose a file using the normal file picker, including from a NAS folder the computer already has permission to open. PRISMA scans it on the computer and preserves a copy in its local database. The original remains on the NAS. Desktop installation requires neither NAS credentials nor AWS credentials for PRISMA.

The first import needs current ClamAV signatures, which PRISMA downloads in the background. Core records can open while signatures are downloading. The launcher filters inherited cloud configuration and the desktop scanner has no GuardDuty fallback. If it cannot scan a file locally, PRISMA refuses the import. [ClamAV signature updates](https://docs.clamav.net/manual/Usage/SignatureManagement.html)

## Local OCR in the desktop package

Each package includes a CPU reader and both Romanian and Russian language packs. The installer places everything under `desktop/ocr` alongside the bundled runtime. No separate OCR software, Python, model account or first-use model download is needed. The ClamAV check for imported documents remains independent. This release installs the reader for local use and testing. It adds no scan action to Clarity and sends nothing to Sol 6.2. Using the assistant with a live account requires a separate integration.

The installed `readOcrPage` entry accepts a trusted in-process connection. For each page it checks the current connection state and exact model ID `gpt-6.2-sol`. With a valid image grant for the same SHA-256, Sol 6.2 supplies the primary suggestion and Tesseract Best supplies a separate local check. Both readings remain visible even on disagreement. Without that connection the reader defaults to local Best. An unavailable model, absent grant, rejected reply or interrupted request leaves the local result and a fallback reason. The reader never retries a submission, switches to a different hosted model or approves a value. A failed local read stays unavailable.

The installed smoke test uses a fictional connection. A future server adapter must bind the status and image grant to the authorized operator, project and page, check the grant again at dispatch, bound request time and confirm the responding model. The current text connection alone grants no image access. The command line below is always offline.

For technical verification, provide one local, single-page PNG. On Windows x64, use PowerShell with the installed runtime.

```powershell
$root = Join-Path $env:LOCALAPPDATA 'Programs\PRISMA'
& "$root\node\node.exe" "$root\desktop\ocr\read.mjs" 'C:\Images\page.png' ro
```

On either supported Mac, adjust the application location if necessary.

```sh
root="/Applications/PRISMA.app/Contents/Resources"
"$root/node/node" "$root/desktop/ocr/read.mjs" "$HOME/Pictures/page.png" ru compare
```

- Choose `ro` or `ru`. The optional last argument defaults to `best`, the higher-precision model family. It can still lose to `fast` on an individual page. Use `fast` for an explicit comparison run. Use `compare` for both readings from the same bytes. This is one engine with two sets of weights.
- A successful read returns JSON with `status: "unverified"`, a source SHA-256, the reader version, language, variant and `suggestion`. Comparison returns both `suggestions.best` and `suggestions.fast`, plus `agreement` of `match` or `different`. The comparison normalizes Unicode NFC and whitespace. It never picks a winner. Verify identifiers, names, dates, counts and stamps against the original even if the readers agree. Blank or unreadable text cannot establish that information is missing.
- Inputs are limited to 8 MiB, 9 million pixels (including a 2480 × 3508 A4 scan at 300 dpi) and 10,000 pixels on either axis. Each call has a 30-second worker deadline and each suggestion has a 16,000 UTF-16 code unit limit. Failure returns an unavailable status and a nonzero exit code. Missing or altered data for a requested variant stops the read, including the entire comparison. Keep output private. The reader writes no business records.

The package uses the portable LSTM build from [tesseract.js-core 6.1.2](https://github.com/naptha/tesseract.js-core/tree/3d12e9b2d4e0e9e64bd0793e2c55b2d8f6404884) and [pinned language files](../tools/ocr-benchmark/models.json). Its embedded Tesseract core differs from the native 5.5.0 benchmark. The build verifies SHA-256 before extraction and installation. See `desktop/ocr/LICENSE.txt` and `desktop/ocr/NOTICE.txt` in the installed application for the Apache 2.0 licence and [component notices](ocr-notices.txt). This software is based in part on the work of the Independent JPEG Group.

The [installed reader check](../scripts/desktop/ocr-smoke.mjs) uses the two clean PNGs from the [fictional OCR fixtures](../tools/ocr-benchmark/fixtures.py). It checks the language-specific text, identifier and date for both variants with an empty executable search path, then compares them. Missing and damaged models are tested on a disposable copy. The fixtures are verification inputs only and are excluded from the installed application.

## Data and cold recovery

The application files and the data folder have separate locations. The data folder is `~/Library/Application Support/PRISMA` on macOS and `%LOCALAPPDATA%\PRISMA` on Windows. The desktop install and uninstall only manage the application payload and shortcuts.

For a cold copy, sign out of PRISMA and restart the computer. Before opening PRISMA, copy the complete data folder to a protected backup location. Keep a copy that preserves the folder's private permissions. Treat the `postgres` folder, `postgres-password` and `installation-id` as confidential data and retain them together.

For recovery, use a compatible package on the same platform. Before opening it, rename any existing data folder to keep it intact. Copy the backed-up folder, including its private permissions, to the original location as a new `PRISMA` folder. If the file manager offers to replace an existing folder, cancel and choose an empty location. Reopen PRISMA and check the recovered records. Only copy a database while PRISMA is closed.

## Qualification and distribution

The desktop workflow builds native private-pilot candidates. It installs or copies the produced package into a clean location on each runner, uses the bundled binary and database, creates a synthetic Company, then checks the same Company and owner after restart and cold recovery. The artifact includes a SHA-256 checksum and the corresponding upstream ClamAV source archive.

Test the downloaded disk image and the **Open Anyway** path on the intended Mac before delivering it. Hosted builds verify the signature structure and the installed runtime, while the actual approval prompt depends on the target macOS and download method. Check the first real workflow with a fictional document and a maintained scanner before entering confidential data.
