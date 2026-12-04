# PRISMA for one computer

The desktop package uses the current Clarity browser application, a bundled API and its own PostgreSQL 17 cluster. It opens a private session for the person who launched it from their OS account. Installation and daily use use normal graphical controls. There is no remote or shared access mode.

## Install and reopen

- **Mac, macOS 13.5 or later.** Choose the Apple Silicon or Intel disk image. Open it and copy **PRISMA** to a folder your account owns. Open the copy. If macOS cannot verify the developer, select **Open Anyway** under **System Settings → Privacy & Security** after checking you received the expected file. [Apple's instructions](https://support.apple.com/102445)
- **Windows x64.** Open `PRISMA-Windows-x64.exe` from the agreed private delivery channel, finish setup, then use the PRISMA desktop or Start menu shortcut.

Close PRISMA through its sign-out action to shut down the private server and database. Closing the browser alone keeps PRISMA running. The icon reopens the browser when the app is already running. A Windows or macOS policy set by the computer's administrator can restrict private software installation.

Choose a file using the normal file picker, including from a NAS folder the computer already has permission to open. PRISMA scans it on the computer and preserves a copy in its local database. The original remains on the NAS. Desktop installation requires neither NAS credentials nor AWS credentials for PRISMA.

The first import needs current ClamAV signatures, which PRISMA downloads in the background. Core records can open while signatures are downloading. The launcher filters inherited cloud configuration and the desktop scanner has no GuardDuty fallback. If it cannot scan a file locally, PRISMA refuses the import. [ClamAV signature updates](https://docs.clamav.net/manual/Usage/SignatureManagement.html)

## Data and cold recovery

The application files and the data folder have separate locations. The data folder is `~/Library/Application Support/PRISMA` on macOS and `%LOCALAPPDATA%\PRISMA` on Windows. The desktop install and uninstall only manage the application payload and shortcuts.

For a cold copy, sign out of PRISMA and restart the computer. Before opening PRISMA, copy the complete data folder to a protected backup location. Keep a copy that preserves the folder's private permissions. Treat the `postgres` folder, `postgres-password` and `installation-id` as confidential data and retain them together.

For recovery, use a compatible package on the same platform. Before opening it, rename any existing data folder to keep it intact. Copy the backed-up folder, including its private permissions, to the original location as a new `PRISMA` folder. If the file manager offers to replace an existing folder, cancel and choose an empty location. Reopen PRISMA and check the recovered records. Only copy a database while PRISMA is closed.

## Qualification and distribution

The desktop workflow builds native private-pilot candidates. It installs or copies the produced package into a clean location on each runner, uses the bundled binary and database, creates a synthetic Company, then checks the same Company and owner after restart and cold recovery. The artifact includes a SHA-256 checksum and the corresponding upstream ClamAV source archive.

Test the downloaded disk image and the **Open Anyway** path on the intended Mac before delivering it. Hosted builds verify the signature structure and the installed runtime, while the actual approval prompt depends on the target macOS and download method. Check the first real workflow with a fictional document and a maintained scanner before entering confidential data.
