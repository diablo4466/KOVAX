<p align="center"><img src="docs/images/banner.png" alt="KOVAX, the performance runner for GTA VI on PC. Made by SunsetX"></p>

<p align="center">
  <a href="../../releases/latest"><img src="docs/images/download.png" height="52" alt="Download for Windows"></a>
  &nbsp;
  <a href="https://discord.gg/8qa6hNUc4"><img src="docs/images/discord.png" height="52" alt="Join the Discord"></a>
</p>

<p align="center">
  <a href="docs/INSTALL.md">Install</a> · <a href="docs/USAGE.md">Guide</a> · <a href="CHANGELOG.md">Changelog</a> · <a href="../../issues">Report a problem</a>
</p>

# KOVAX: the GTA 6 PC runner built for smooth FPS

**KOVAX runs GTA 6 (GTA VI, Grand Theft Auto VI) on your Windows PC.** It takes your own unpacked game files, tunes them for your graphics card, and starts the game with one Play button. FPS boost, frame generation, shader preparation, more than 110 graphics settings and one-press updates, all in one free app.

![The Play page of KOVAX](docs/screenshots/play.png)

## Get playing

1. **Download** `KOVAX-Setup-0.1.0.exe` from [Releases](../../releases/latest) and open it.
2. Press **Set up KOVAX**. It gets everything the runner needs, about 500 MB, and checks every file.
3. Choose **Boost**, **Balanced** or **Original**.
4. KOVAX **finds your game by itself**. If it does not, pick `game_scarlett_master.exe` or its folder.
5. Let it **prepare the shaders** once, then press **Play**. Your old saves are already in.

> You need your own unpacked copy of the game. KOVAX contains no game files and does not help you get any.

## Made for smooth GTA 6 FPS

|                |                                                                                                                            |
| -------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Boost**      | One press switches to the lightest settings for your card. Every change is listed, and one press puts it back              |
| **Profiles**   | Original, Performance, Balanced, Quality, Ultra Smooth, Clean Gameplay, Cinematic, Radeon and Custom                       |
| **NVIDIA**     | DLSS, frame generation up to 4x where your card can do it, Reflex, Ray Reconstruction                                      |
| **AMD**        | FSR, frame generation 2x, and a mode made for Radeon (experimental)                                                        |
| **Shaders**    | Prepared before you play, so the game loads faster and stutters less                                                       |
| **VRAM**       | A budget for the game, a warning before it runs full, and textures that can step down by themselves                        |
| **Processor**  | A start plan for your CPU, render threads, async compute, and KOVAX steps back while you play                              |
| **Fast start** | Skips the intro. **Play GTA VI** in the Start menu starts the game without opening KOVAX first                             |
| **More**       | 20 and more performance settings: texture cache, pipelines, VSync, DLSS model, ray tracing, Windows power plan, controller |

How many FPS you get depends on your PC. KOVAX measures your real frames and never counts generated ones as real.

## F10: every graphics setting, in the game

![The F10 menu](docs/images/f10-menu.png)

The same settings, more than 110 of them, are on the **Graphics** page of KOVAX too, so you can set everything up before you start.

## F9: your numbers, live

<img align="right" width="380" src="docs/images/f9-panel.png" alt="The F9 panel with example numbers">

- FPS on screen and real FPS, side by side
- Frame time, 1% low, 0.1% low
- GPU load, heat, power and clock
- VRAM in use and what the game may have
- CPU and RAM

The picture shows example numbers.

<br clear="right">

## Everything in one place

![The Performance page](docs/screenshots/performance.png)

![The Graphics page](docs/screenshots/graphics.png)

## Your old saves come along

KOVAX looks for GTA VI saves you already have and puts the newest in by itself. They are copied, so nothing is lost, and you can switch to another one with one press. After that it backs up your saves while you play.

## And the rest

A live **Monitor** with the result of every game you played, and **Check and repair** for damaged files. The [guide](docs/USAGE.md) goes through every page.

## What you need

|               |                                                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------- |
| Windows       | 10 or 11, 64-bit                                                                                                    |
| Graphics card | NVIDIA GeForce RTX. Radeon RX 6000 or newer is experimental                                                         |
| Memory        | 16 GB                                                                                                               |
| Free space    | 3 GB to set up, about 8 GB to prepare the shaders. While you play it can grow by up to 80 GB, less on a small drive |
| Game          | Your own unpacked GTA VI files with `game_scarlett_master.exe`                                                      |

## Questions

**How do I run GTA 6 on PC with KOVAX?** Install KOVAX, press Set up, let it find your unpacked GTA 6 files, prepare the shaders and press Play. That is all.

**How does it keep GTA 6 smooth?** It prepares the shaders before you play, keeps an eye on your video memory, and adds frame generation and Reflex where your card has them. **Boost** gives the most FPS.

**Is it free?** Yes, free and open source.

**Windows says "Windows protected your PC".** The setup is new and not signed. Compare it with `SHA256SUMS.txt` in the release, then press More info, Run anyway.

**Does it change my game files?** No. Everything KOVAX makes is in its own folder, and uninstalling copies your saves to Documents first.

**It stutters or closes.** Prepare the shaders, update your graphics driver, and press Check and repair. If that does not help, come to the [Discord](https://discord.gg/8qa6hNUc4).

## Made by SunsetX

KOVAX is made by **SunsetX**. Owner: **Diablo**.
Help, news and new versions: **[discord.gg/8qa6hNUc4](https://discord.gg/8qa6hNUc4)**

<sub>A fan project. Not made or supported by Rockstar Games or Take-Two Interactive.</sub>
