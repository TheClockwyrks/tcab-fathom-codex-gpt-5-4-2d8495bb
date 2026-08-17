# Fathom

Fathom is a browser game about hunting and being hunted in a dark deep-sea maze. You pilot a glowing forager through flooded corridors, eat plankton to widen your light and vision window, ping sonar around corners, and survive three predators that each key off a different signal.

## Install

```bash
npm ci
```

## Development

```bash
npm run dev
```

## Production Build

```bash
npm run build
```

The static site is written to `dist/`.

## Preview The Build

```bash
npm run preview
```

## Controls

- `Arrow keys` or `WASD`: move
- `Space`: sonar pulse
- `Shift`: ink cloud
- `Esc` or `P`: pause
- `M`: mute
- `Enter` or `Space`: confirm menu selection
- `` ` ``: toggle the debug overlay

## Debug API

The game exposes `window.__fathom` for deterministic automation and inspection. It includes reset/step controls, state posing helpers, input injection, and `snapshot()` for JSON-safe state reads.
