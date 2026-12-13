# Brief — interface (`src/input/`, `src/ui/`)
Goal: playable instantly on a phone with two thumbs and on a computer with keyboard + mouse; UI with the polish of a real game.

1. **Input** (`inputModule` fills `ctx.input`, see `InputState` in types.ts; `main.ts` resets `jumpPressed` and `look` at the end
   of each frame, so accumulate into them from events):
   - Keyboard by physical `e.code` (works on AZERTY and QWERTY): WASD + arrows to move, Space to jump/glide. Prevent page scroll.
   - Mouse: click on the canvas requests pointer lock (inside try/catch; may be refused in the hosting sandbox) → mouse look;
     when not locked, drag with the button held to look. Sensible sensitivity.
   - Gamepad: left stick move, right stick look, A/Cross jump.
   - Touch (when `quality.isTouch`): a floating joystick that appears where the left thumb lands (left ~45 % of the screen),
     drag anywhere on the right side to look, and a large jump/glide button bottom-right (label/icon changes while airborne:
     "Planer"). True multi-touch with pointer events, pointer capture, dead zone, no accidental scroll/zoom/selection/context
     menu, safe-area insets (`env(safe-area-inset-*)`), works in landscape and portrait; in portrait show a discreet,
     non-blocking "tourne ton téléphone" hint. Keep `lastDevice` up to date.
2. **UI** (`uiModule`, plain DOM + CSS inside `ctx.uiRoot`, no framework, no external font — craft a strong look with system
   fonts, text strokes/shadows, gradients; chunky, rounded, playful, readable over a bright scene):
   - Title screen (`phase === 'title'`): game title "La Cité Perchée", a short line of flavour, a big "Jouer" button (the tap is
     the user gesture that also unlocks audio and may request fullscreen in try/catch), control hints adapted to the device.
     The 3D scene stays visible behind (the camera orbits).
   - HUD while playing: crystal counter (icon + n/12) with a pop on pickup, run timer, toast with the island name when
     `player.lastIsland` changes, contextual one-time hints (move, jump, "en l'air : appuie pour planer", updraft), a pause/settings
     button (resume, quality low/medium/high via `applyTier` + `quality:changed`, sound on/off — expose mute state via a
     `CustomEvent('cite:mute', {detail: boolean})` on `window` for the audio module).
   - Fade to white on `player:fall`, fade back on `player:respawn`. Flash/pulse feedback on `crystal:collected`.
   - Win screen on `game:win`: time, "Rejouer" (simple `location.reload()` is acceptable).
   - The whole UI tints slightly with `env.timeOfDay` (optional).
   Never block the canvas: only interactive elements get `pointer-events: auto`.

Verify with `tools/shot.mjs` on `--device mobile`, `--device portrait` and desktop (title with `--title`, HUD, pause menu,
win screen via `--eval "__game.ctx.events.emit('game:win',{time:83.2})"`), and drive the touch controls with a custom
Playwright script (touchscreen / dispatched pointer events) to prove the joystick moves the player and the button jumps.
