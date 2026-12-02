# REAPER on macOS

This is the typing keyboard, MIDI clip, Media Explorer, Global Sampler, and track-panel scroll setup from REAPER 7.86 on macOS. The wheel shortcuts and scroll reversal settings also record the arrange behavior that the track-panel change was made to match.

| Shortcut | Action |
| --- | --- |
| Option + K | Toggle Typing MIDI Keyboard. Select an instrument track, then play with the panel focused. |
| Option + Shift + M | Insert a MIDI item on the selected track. A time selection sets the clip bounds. |
| Option + F8 | Start or stop Global Sampler capture. |
| Option + F9 | Open or close the Global Sampler waveform. |

The typing keyboard has Wide Chromatic and Piano layouts, octave selection, and optional live scale lock. Global Sampler starts off. When enabled it holds roughly the last 60 seconds of REAPER's monitoring output in memory. Drag a selection from its waveform to a track to keep it.

## Restore

1. In REAPER, open **Options → Show REAPER resource path in Finder**. Install [ReaImGui](https://github.com/cfillion/reaimgui), [SWS](https://www.sws-extension.org/), and [js_ReaScriptAPI](https://github.com/juliansader/ReaExtensions) if needed. Install **Global Sampler** via [ReaPack](https://reapack.com/) using [BirdBird's repository index](https://raw.githubusercontent.com/Bird-Bird/ReaScript_Testing/main/index.xml). The installed Global Sampler script version when this snapshot was taken was 0.99.8.4.
2. Copy the two action scripts in [Scripts](Scripts) into the resource folder's `Scripts` directory. Copy `__startup.lua` there too. If that file already exists, add the sampler reset lines to your existing startup script. It runs once at launch to set capture off.
3. In **Actions → Show action list → Key map**, import [macOS.ReaperKeyMap](macOS.ReaperKeyMap) with all sections. This imports the four global keyboard shortcuts and the three mousewheel shortcuts shown in the file. Review any shortcut conflicts with your existing bindings.
4. In **View → Monitoring FX**, add **JS: Global Sampler** if absent and bypass that effect so it starts off. The [Monitoring FX excerpt](preferences/reaper-hwoutfx.ini) records the installed effect and bypass state.
5. In **Media Explorer**, enable **Auto-play**, **Tempo match**, and **Preserve pitch when changing rate**. **Start on bar** was off for immediate preview when selecting files. The [REAPER preferences excerpt](preferences/reaper.ini) records the persisted autoplay and tempo matching values.
6. In **Preferences → Editing Behavior → Mouse Modifiers**, select **Track control panel → mousewheel** and set **Default action** to **Scroll TCP reversed**. The setting is recorded in the [mouse modifiers excerpt](preferences/reaper-mouse.ini). The original arrange configuration had **Reverse vertical scroll** and **Reverse horizontal scroll** enabled under **General → Keyboard/Multitouch**, paired with the captured mousewheel shortcuts.

The preference files are excerpts. Apply the corresponding settings or merge the listed values into the matching sections of your own files.

For the original Virtual MIDI Keyboard troubleshooting, the test instrument track was set to **Input: MIDI → Virtual MIDI Keyboard → All Channels**, with record arm and input monitoring on. These are project-level track settings. The typing keyboard action handles routing temporarily for the selected track.
