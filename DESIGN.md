# NutriLens — Design System Reference (`Obsidian Glass`)

- **Theme Mode:** Dark-Mode Only (`v1.0` — Obsidian Glass)
- **Viewport Target:** `390px` mobile-first PWA (`min 360px`, `max 430px` centered)
- **Canonical Engineering Spec:** [.agents/rules/ui-spec.md](.agents/rules/ui-spec.md)
- **Locked Stitch Project:** `7063280624982262071` — https://stitch.withgoogle.com/projects/7063280624982262071
- **Locked Stitch Design System Asset:** `assets/12771795284109959118`

## Palette Summary

| Token | Value | Role |
|---|---|---|
| `--bg-canvas` | `#090C10` | Deep obsidian page canvas (food photography pops against it) |
| `--bg-card` / `--border-card` | `#11161E` / `#1F2833` | Elevated cards and `1px` hairline borders |
| `--glass-bg` / `--glass-border` | `rgba(255,255,255,0.06)` / `rgba(255,255,255,0.13)` | Frosted liquid glass (`blur(18px)`) for HUD pills, segmented tracks, tab bars, and sticky docks |
| `--thumb-neutral-bg` | `rgba(255,255,255,0.16)` | Continuous sliding frosted-glass thumb (`240ms cubic-bezier(0.22, 1, 0.36, 1)`) |
| `--signal-emerald` / `--signal-emerald-cta` | `#10B981` / `#0F9D6E` | Primary CTA, High confidence, positive plate balance |
| `--signal-saffron` / `--signal-saffron-text` | `#F59E0B` / `#FCD34D` | Medium confidence, partial micronutrient coverage, Hot Day `>32°C`, Best Before |
| `--signal-coral` / `--signal-coral-text` | `#EF4444` / `#FCA5A5` | Low confidence, Use By discard warning, active leftover badge |
| `--text-primary` / `--text-secondary` | `#F8FAFC` / `#94A3B8` | Primary & secondary readable ink (WCAG 2.2 AA) |

## Typography & Motion
- **Display:** `Manrope` (self-hosted or system sans fallback)
- **Body & Numerals:** `Inter` with `font-variant-numeric: tabular-nums` on every range, stepper, and countdown timer
- **Segmented Sliders:** Continuous `.glass-thumb` sliding via CSP-safe `[data-active-index]` CSS classes (zero inline `style=`)
- **Onboarding Steps:** Directional horizontal slide + opacity cross-fade (`280ms cubic-bezier(0.22, 1, 0.36, 1)`)

## Locked Stitch Screen Registry (v2 Canonical Set)

| # | Screen | Stitch Screen ID |
|---|---|---|
| 1 | Onboarding Step 1 of 3 — Profile & Goals | `0a4e28cba95f4c1ca425fcf41104d060` |
| 2 | Onboarding Step 2 of 3 — Quick Setup (v2 Smooth Sliders) | `22cb9233fbef4f0380724c9cdecc87ac` |
| 3 | Onboarding Step 3 of 3 — Kitchen & Diet (v2 Smooth Slider) | `306bdea631d3432ea574bc47ed8ba0ae` |
| 4 | Today Home — Landing Page | `c43ffc42accd4feca013ffd219e92253` |
| 5 | Live Camera Viewfinder (v2 · With Back Button) | `d14ac18cadb346a086ab0c550d20e2ca` |
| 6 | Pre-Meal Confirm Sheet (v2 · Smooth Oil Sliders) | `3f4d1cab12c947398ba3ebb082d1da39` |
| 7 | Pre-Meal Verdict Screen | `9f8f0719a52f4240959df9664b5d5d8e` |
| 8 | Freshness & Storage Drawer (v2 · Smooth Sliding Tabs) | `39493f53a064483788e8b9d8f55c43aa` |
| 9 | Profile Safety Modes Preview | `57049169437a49189b790b55d6d64e58` |
| 10 | Settings & Local Controls | `c9caeb54259d4fadba724fa5b2c9a1e9` |

> **Implementation Reminder:** Stitch prototype HTML uses CDN links and inline `style="width: ...%"` for preview convenience. All production React components in `apps/web` must follow [.agents/rules/ui-spec.md](.agents/rules/ui-spec.md) strictly (zero external CDNs, zero inline `style=`, native `<progress>` / `<svg>` attributes, and static CSS `[data-active-index]` sliding thumbs).
