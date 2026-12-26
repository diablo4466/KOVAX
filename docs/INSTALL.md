# Installing KOVAX

## Install

1. Download `KOVAX-Setup-0.1.0.exe` from the releases page.
2. Open it. It installs for you only and does not ask for administrator rights.
3. Windows may show "Windows protected your PC", because the setup is new and not signed. Check the file first (below), then press **More info** and **Run anyway**.
4. Start KOVAX and press **Set up KOVAX**.

### Check the download

Open PowerShell in the folder of the file and compare the result with `SHA256SUMS.txt` on the same releases page:

```powershell
Get-FileHash .\KOVAX-Setup-0.1.0.exe -Algorithm SHA256
```

## What setting up does

It downloads what the runner needs for your card, about 500 MB, once. Every file is checked before it is used. Then it asks how the game should run, looks for your game, and offers to prepare the shaders.

On NVIDIA cards KOVAX then offers one more step: 2 GB of shader memory and a pipeline store in the driver, for the KOVAX engine only. Windows asks you once. You can say no; the game still starts.

## Where everything is

| Folder | What is in it |
| --- | --- |
| `%LOCALAPPDATA%\Programs\KOVAX` | The program |
| `%LOCALAPPDATA%\KOVAX Runner` | Engine, shaders, game settings, saves and measurements |
| `%APPDATA%\KOVAX` | Settings of the program, save backups and logs |

No file in the folder of your game is changed.

## Update

Press **Update** when KOVAX says a new version is out. It downloads the setup, checks it, installs it and opens again. **Settings, Look for an update** asks by hand.

Or open the setup of the newer version yourself. Settings, engine, shaders and saves stay either way.

## Uninstall

Windows **Settings, Apps, Installed apps, KOVAX, Uninstall**, or **Settings, Uninstall** in KOVAX.

It asks whether the engine, shaders and settings should go too. If you say yes, your saves and save backups are copied to Documents first, and nothing is deleted if that copy is not complete. If you say no, a later install carries on where you left off.

Without questions, for scripts:

```
"%LOCALAPPDATA%\Programs\KOVAX\Uninstall KOVAX.exe" /S        keeps engine, settings and saves
"%LOCALAPPDATA%\Programs\KOVAX\Uninstall KOVAX.exe" /S /ALL   removes them, saves go to Documents
```

The settings in the NVIDIA driver stay. They only apply to the KOVAX engine. To remove them, open NVIDIA Control Panel, **Manage 3D settings, Program Settings**, choose `KOVAX-Engine.exe` and press **Remove**.

## Help

Come to the SunsetX Discord: <https://discord.gg/8qa6hNUc4>
