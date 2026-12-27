# Vanguard Tactical Range — ميدان الرماية التكتيكي

A lightweight, photorealistic 3D first-person indoor tactical shooting range built with **React**, **TypeScript**, **Tailwind CSS**, and **Three.js**.

## Included 3D Assets (`public/models/`)
- `shooting_range.glb` — Indoor tactical firing range with 10 motorized target lanes, overhead LEDs, chrome rails, glass dividers, and ballistic backstop.
- `ak74u.glb` — Rigged first-person arms & AKS-74U (Krinkov) rifle with 7 skeletal animations (`DRAW`, `IDLE`, `INSPEC`, `SHOOT`, `RELOAD1`, `RELOAD2`, `OLSER`).

## Run Locally
```bash
npm install
npm run dev
```
Open `http://localhost:3000`.

## Controls
- `WASD` / Arrows: Move (`Shift` Sprint, `C` Crouch, `Space` Jump)
- `Mouse`: Aim (Click to lock pointer, or drag to aim when unlocked)
- `Left Click` / `J`: Fire
- `Right Click` / `E`: Aim Down Sights (Iron Sights)
- `R`: Reload (`RELOAD1` tactical / `RELOAD2` empty)
- `Q`: Toggle Auto / Semi Fire
- `F`: Inspect Weapon
- `T` / `G`: Move active lane target closer / farther
- `B`: Toggle Bodycam Optics
- `M`: Mute Audio
- `P` / `Esc`: Pause
