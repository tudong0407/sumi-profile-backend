# MASTER.md — `realm.thodong.com` Design System & Engineering Contract (SuMi Ver 2.8)

> **Single Source of Truth** for the `sumi-realm/` static Cloudflare Pages web portal (**« Vạn Giới Chinh Đồ »**).  
> **Aesthetic Archetype:** Imperial Xianxia Grand-Strategy War Table (*Precision Matte Dark*).

---

## 1. Surface Polarity & Stepped Matte Dark Ramps

- **Strict Dark Polarity Only (`data-theme="dark"`):** Stepped charcoal matte hierarchy eliminates pure `#000000` / `#FFFFFF` optical glare.
- **Surface Ramp:**
  - `--surface-0: #0C0C0E` (Deep map canvas void & sunken input wells)
  - `--surface-1: #141418` (Command header, right hex inspector / panel rail)
  - `--surface-2: #1C1C22` (Cards, metric tiles, chips, segmented containers)
  - `--surface-3: #25252D` (Active pills, hover elevation, slider tracks)
  - `--surface-4: #2F2F39` (Interactive focus lifts & pressed surfaces)
  - `--surface-glass: rgba(16, 16, 21, 0.88)` (Floating tactical dock, minimap, zoom stack, legend bar with `backdrop-filter: blur(12px)`)

## 2. Ink Hierarchy & WCAG AA Contrast (`>= 4.5:1`)

- `--ink-1: #EEEEEE` (Primary labels, coordinates, titles — contrast `> 16:1` on `#0C0C0E`)
- `--ink-2: rgba(238, 238, 238, 0.72)` (Secondary body copy, descriptions — contrast `> 9.5:1`)
- `--ink-3: #8E8E9B` (Captions, metadata labels, telemetry dividers — contrast `>= 5.3:1`)

## 3. Imperial Xianxia Accent System

| Role | Token | Hex / Value | Usage |
|---|---|---|---|
| **Imperial Gold** | `--gold` / `--gold-bright` | `#D9A84E` / `#EBC374` | Primary active tabs, 169-hex Đế Đô, Quan Đạo roads, Citadel highlights, focus rings |
| **Jade** | `--jade` | `#2EB886` | Friendly citadels, valid placement verdicts, scout vision, live WS online status |
| **Cinnabar** | `--cinnabar` | `#E05252` | `250×250` No-Base Core zone perimeter, hostile marches, radar threat alerts, permadeath danger |
| **Azure** | `--azure` | `#3B82F6` | Rivers, Bích Ngọc Lake, Eastern Sea, winter ice transitions, logistics water status |

## 4. Dual-Inset Hairlines & Concentric Radii

- **Dual-Inset Hairlines:**
  - `--hairline-ring-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.07), inset 0 1px 0 0 rgba(255, 255, 255, 0.09)`
  - `--hairline-bottom-shadow: inset 0 -1px 0 0 rgba(255, 255, 255, 0.08)`
  - `--shadow-ambient: 0 14px 34px -10px rgba(4, 4, 8, 0.65)`
- **Concentric Radii Scale (`outer = inner + padding`):**
  - `--r-xs: 6px` (chips, compact buttons, micro boxes)
  - `--r-sm: 10px` (segmented controls, metric boxes, zoom buttons)
  - `--r-md: 14px` (panel cards, inspector hero row, minimap shell)
  - `--r-lg: 18px` (floating tactical dock)
  - `--r-pill: 999px` (status pills, legend bar, difficulty badges)

## 5. Typography & Tabular Precision

- **Display (`h1`, `h2`):** `Plus Jakarta Sans` (`600`–`700`), `text-wrap: balance`, tight tracking (`-0.02em`).
- **Body & UI:** `Be Vietnam Pro` (`400`–`600`), Vietnamese diacritic native clarity.
- **Telemetry & Metrics:** `JetBrains Mono` with mandatory `font-variant-numeric: tabular-nums` (`.tnum`) on all `(q, r)` coordinates, FPS counters, LOD tiers, TL/LT numbers, HP/DEF, and march ETA timers.

## 6. 60 FPS Canvas2D 3-LOD Hex Engine Contract

- **Self-Contained Client Package:** Zero imports outside `sumi-realm/`.
- **Device Pixel Ratio Cap:** `dpr = Math.min(2, window.devicePixelRatio || 1)`.
- **Draw Budget Cap:** `computeVisibleHexWindow` strictly enforces `<= 900` rendered hex cells per frame across `900×900` (`810,000` hexes) and `1200×1200` worlds:
  - **LOD 0 (`hexSize >= 18`):** Close tactical view — Top-Down `vg_tile_01..20` seamless WebP sprites (`https://cdn.thodong.com/assets/realm/tiles/...`) with graceful procedural biome-fill + vector glyph fallback, mine diamonds, soil grades, and diamond citadel palace keeps.
  - **LOD 1 (`8 <= hexSize < 18`):** Regional view — macro-stepped (`step >= 2`) crisp hex tiles, Quan Đạo routes, watchtowers, and city markers.
  - **LOD 2 (`hexSize < 8`):** Macro strategic view — cached `200×200` offscreen overview texture + crisp Quan Đạo vectors, `250×250` No-Base boundary, capital ring, and citadel beacons (`1` `drawImage` blit + overlays).
- **World Geometry Parity (1:1 with `realmWorldEngine.js`):**
  - **Imperial Capital `(450, 450)`:** Exact `169`-hex circular hexagon (`hexDistance <= 7`) with 6 symmetric gates — never square.
  - **No-Base Core Zone:** Dashed `250×250` boundary (`|q - 450| <= 125 && |r - 450| <= 125`, toggleable).
  - **Player Citadels (`Lv.1..8`):** Symmetric cube-offset footprints (`1 → 5 → 7 → 10 → 13 → 15 → 17 → 19` hexes).
  - **Radar Perimeter:** Toggleable `120–144` hex early-warning ring centered on active citadel.
  - **3-Layer Fog of War:** Layer 0 dark mist + pale terrain silhouette, Layer 1 explored tint, Layer 2 full illumination around Capital, 20 Trade Cities, Quan Đạo roads, Citadels, Watchtowers, and Marches.
  - **4 Tactical Overlays:** `terrain`, `political`, `logistics`, `trade`.
- **Idle & Motion Discipline:** Dirty-flag rendering when stationary; `@media (prefers-reduced-motion: reduce)` snaps `flyToHex` instantly and freezes pulsing/snow animations.

## 7. Accessibility, Anti-Slop & Responsive Layout

- **Zero AI-Slop:** Zero gradient-clipped headings (`background-clip: text`), zero raw Unicode pictograph emojis in structural UI (crisp inline SVGs only), zero placeholder URLs or buzzword copy.
- **Landmarks & Keyboard:** Semantic `<header role="banner">`, `<main>`, `<aside>`, explicit `aria-label` on icon buttons, high-contrast `:focus-visible` gold ring (`2px solid var(--gold)`).
- **Responsive Breakpoints (`0px` horizontal overflow):**
  - Desktop (`1440×900`): Full-bleed Canvas Stage + floating Left Tactical Dock + `348px` Right Inspector/Panel Rail.
  - Tablet (`768×1024`): Auto-collapsed Left Dock (`Điều Khiển` toggle FAB) + `296px` or stacked Inspector rail.
  - Mobile (`375×812`): Compact Command Header + `62vh` Canvas Stage + full-width drawer dock & stacked Inspector/Panel Rail.

## 8. Task 8 Gameplay Panel Slot Architecture

All interactive gameplay panels mount cleanly inside dedicated slots without mutating map canvas geometry:

- `#panelSlotCitadel` (`data-panel-slot="citadel"`) — Base placement, `Lv.1..8` upgrades, 4-slot tile facility builder
- `#panelSlotMarch` (`data-panel-slot="march"`) — Troop dispatch, scout vision, ambush/retreat & siege status
- `#panelSlotTrade` (`data-panel-slot="trade"`) — 20 regional trade cities, cargo routes, diplomacy & treaties
- `#panelSlotLabyrinth` (`data-panel-slot="labyrinth"`) — Tempest Slime Labyrinth floors, entry fees & visitor logs
- `#panelSlotBridge` (`data-panel-slot="bridge"`) — `Tri Linh → Linh Thạch` progressive bracket bridge (`120k/225k` caps) & Web Shop
- `#modalSlotPermadeath` (`data-panel-slot="permadeath-modal"`) — 2-step Pet Permadeath confirmation modal separating Chân Thần/unique gear loss vs safe Signature/Vĩ Bệ preservation
