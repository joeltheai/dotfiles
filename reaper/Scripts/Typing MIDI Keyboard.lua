-- @description Typing MIDI Keyboard
-- @version 1.1
-- @about A focused typing keyboard with wide and piano layouts and live scale snap.
local r = reaper
if not r.ImGui_GetBuiltinPath then
  r.MB('Install ReaImGui to use this action.', 'Typing MIDI Keyboard', 0)
  return
end

package.path = r.ImGui_GetBuiltinPath() .. '/?.lua;' .. package.path
local ui = require('imgui')('0.9')
local ctx = ui.CreateContext('Typing MIDI Keyboard')

-- Run the action again to close the panel without a ReaScript prompt.
r.set_action_options(1 | 4)
local nativeKeyboard = 40377 -- View: Show virtual MIDI keyboard
if r.GetToggleCommandStateEx(0, nativeKeyboard) == 1 then
  r.Main_OnCommand(nativeKeyboard, 0)
end

local function makeChromaticMap()
  local rows = {
    'Z X C V B N M Comma Period Slash',
    'A S D F G H J K L Semicolon Apostrophe',
    'Q W E R T Y U I O P LeftBracket RightBracket Backslash',
    'GraveAccent 1 2 3 4 5 6 7 8 9 0 Minus Equal',
  }
  local map = {}
  for _, row in ipairs(rows) do
    for key in row:gmatch('%S+') do
      map[#map + 1] = ui['Key_' .. key]
    end
  end
  return map
end

local chromatic = makeChromaticMap()
local piano = {
  ui.Key_Z, ui.Key_S, ui.Key_X, ui.Key_D, ui.Key_C, ui.Key_V, ui.Key_G,
  ui.Key_B, ui.Key_H, ui.Key_N, ui.Key_J, ui.Key_M,
  ui.Key_Q, ui.Key_2, ui.Key_W, ui.Key_3, ui.Key_E, ui.Key_R, ui.Key_5,
  ui.Key_T, ui.Key_6, ui.Key_Y, ui.Key_7, ui.Key_U, ui.Key_I, ui.Key_9,
  ui.Key_O, ui.Key_0, ui.Key_P,
}
local scales = {
  {'Off'},
  {'Major',        {[0]=true, [2]=true, [4]=true, [5]=true, [7]=true, [9]=true, [11]=true}},
  {'Natural minor',{[0]=true, [2]=true, [3]=true, [5]=true, [7]=true, [8]=true, [10]=true}},
  {'Major pentatonic',{[0]=true, [2]=true, [4]=true, [7]=true, [9]=true}},
  {'Minor pentatonic',{[0]=true, [3]=true, [5]=true, [7]=true, [10]=true}},
  {'Blues',        {[0]=true, [3]=true, [5]=true, [6]=true, [7]=true, [10]=true}},
}
local roots = {'C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'}
local scaleItems = {}
for _, entry in ipairs(scales) do scaleItems[#scaleItems + 1] = entry[1] end
local scaleMenu = table.concat(scaleItems, '\0') .. '\0'
local rootMenu = table.concat(roots, '\0') .. '\0'
local settings = 'Typing MIDI Keyboard'
local function savedOption(name, default, maximum)
  local value = math.tointeger(tonumber(r.GetExtState(settings, name)))
  return value and value >= 0 and value <= maximum and value or default
end

local layout = savedOption('layout', 0, 1)
local root = savedOption('root', 0, #roots - 1)
local scale = savedOption('scale', 0, #scales - 1)
local octave = savedOption('octave', 3, 5)

local function saveOption(name, changed, value)
  if changed then r.SetExtState(settings, name, tostring(value), true) end
  return value
end
local route, lastNoteOff, lastPitch
local heldKeys, heldPitches = {}, {}

-- REAPER encodes the VKB as MIDI input device 62. Use channel 1.
local vkbInput = 4096 | (62 << 5)
local properties = {I_RECINPUT=vkbInput, I_RECARM=1, I_RECMON=1}
local function validRoute()
  return route and r.ValidatePtr2(route.project, route.track, 'MediaTrack*')
end

local function restoreRoute()
  if validRoute() then
    for property, value in pairs(route.previous) do
      if r.GetMediaTrackInfo_Value(route.track, property) == properties[property] then
        r.SetMediaTrackInfo_Value(route.track, property, value)
      end
    end
  end
  route = nil
end

local function attach(project, track)
  local previous = {}
  for property, value in pairs(properties) do
    local old = r.GetMediaTrackInfo_Value(track, property)
    if old ~= value then
      previous[property] = old
      r.SetMediaTrackInfo_Value(track, property, value)
    end
  end
  route = {project=project, track=track, previous=previous}
end

local function hasOtherKeyboardTracks(project, target)
  for i = 0, r.CountTracks(project) - 1 do
    local track = r.GetTrack(project, i)
    if track ~= target and r.GetMediaTrackInfo_Value(track, 'I_RECARM') == 1 then
      local input = math.floor(r.GetMediaTrackInfo_Value(track, 'I_RECINPUT'))
      if input >= 0 and input & 4096 ~= 0 then
        local device, channel = (input >> 5) & 63, input & 31
        if device >= 62 and channel <= 1 then return true end
      end
    end
  end
  return false
end

local function midi(status, pitch, velocity)
  r.StuffMIDIMessage(0, status, pitch, velocity)
end

local function release(key)
  local pitch = heldKeys[key]
  if not pitch then return end
  heldKeys[key] = nil
  heldPitches[pitch] = heldPitches[pitch] - 1
  if heldPitches[pitch] == 0 then
    heldPitches[pitch] = nil
    midi(0x80, pitch, 0)
    lastNoteOff = r.time_precise()
  end
end

local function releaseAll()
  for key in pairs(heldKeys) do release(key) end
end
r.atexit(function()
  releaseAll()
  restoreRoute()
  r.set_action_options(8)
end)

local function snap(pitch)
  local allowed = scales[scale + 1][2]
  if not allowed or allowed[(pitch - root) % 12] then return pitch end
  for distance = 1, 11 do
    local below, above = pitch - distance, pitch + distance
    if below >= 0 and allowed[(below - root) % 12] then return below end
    if above <= 127 and allowed[(above - root) % 12] then return above end
  end
  return pitch
end

local function play(map)
  for key in pairs(heldKeys) do
    if not ui.IsKeyDown(ctx, key) then release(key) end
  end
  for i, key in ipairs(map) do
    if not heldKeys[key] and ui.IsKeyPressed(ctx, key, false) then
      local note = (octave + 1) * 12 + i - 1
      if note <= 127 then
        local pitch = snap(note)
        lastPitch = pitch
        heldKeys[key] = pitch
        heldPitches[pitch] = (heldPitches[pitch] or 0) + 1
        if heldPitches[pitch] == 1 then midi(0x90, pitch, 96) end
      end
    end
  end
end

local function updateRoute(project, target, focused)
  if route and not validRoute() then
    releaseAll()
    route = nil
  end
  local recording = r.GetPlayStateEx(project) & 4 ~= 0
  local changing = route and (route.project ~= project or route.track ~= target)
  if changing or not focused then
    releaseAll()
    if route and r.GetPlayStateEx(route.project) & 4 == 0 then
      if not lastNoteOff or r.time_precise() - lastNoteOff > 0.15 then restoreRoute() end
    end
  end
  if not focused then return false, 'Click this panel to play.' end
  if changing and route then return false, 'Waiting to switch tracks.' end
  if not target then return false, 'Select one instrument track.' end
  if hasOtherKeyboardTracks(project, target) then
    releaseAll()
    return false, 'Another armed track is receiving the Virtual MIDI Keyboard.'
  end
  if not route then
    if recording then return false, 'Stop recording before changing the keyboard input.' end
    attach(project, target)
  end
  local _, name = r.GetTrackName(target)
  return true, 'Playing ' .. name
end

local function update()
  ui.SetNextWindowSize(ctx, 480, 210, ui.Cond_FirstUseEver)
  local visible, open = ui.Begin(ctx, 'Typing MIDI Keyboard', true)
  if visible then
    local focused = ui.IsWindowFocused(ctx, ui.FocusedFlags_ChildWindows)
    local project = r.EnumProjects(-1, '')
    local target = r.CountSelectedTracks(project) == 1 and r.GetSelectedTrack(project, 0) or nil
    local ready, status = updateRoute(project, target, focused and open)
    layout = saveOption('layout', ui.Combo(ctx, 'Layout', layout, 'Wide chromatic (47 keys)\0Piano (29 keys)\0'))
    scale = saveOption('scale', ui.Combo(ctx, 'Scale lock', scale, scaleMenu))
    if scale ~= 0 then
      root = saveOption('root', ui.Combo(ctx, 'Root', root, rootMenu))
    end
    octave = saveOption('octave', ui.SliderInt(ctx, 'Lowest octave', octave, 0, 5))
    if ready then
      local mods = ui.GetKeyMods(ctx)
      local shortcuts = ui.Mod_Ctrl | ui.Mod_Alt | ui.Mod_Super | ui.Mod_Shift
      if mods & shortcuts == 0 and not ui.IsAnyItemActive(ctx) and not ui.IsPopupOpen(ctx, '', ui.PopupFlags_AnyPopupId) then
        play(layout == 0 and chromatic or piano)
      else
        releaseAll()
      end
    end
    ui.TextWrapped(ctx, status)
    if lastPitch then
      ui.Text(ctx, ('Last note: %s%d'):format(roots[lastPitch % 12 + 1], lastPitch // 12 - 1))
    end
    ui.TextWrapped(ctx, layout == 0 and 'Notes rise left to right, starting at Z, then A, Q, and the number row.' or
      'White keys start on Z and Q. Sharps and flats sit in the row above.')
    ui.End(ctx)
  else
    local project = r.EnumProjects(-1, '')
    updateRoute(project, nil, false)
  end
  if open then
    r.defer(update)
  else
    releaseAll()
    local function finish()
      if validRoute() and r.GetPlayStateEx(route.project) & 4 ~= 0 then
        r.defer(finish)
      elseif lastNoteOff and r.time_precise() - lastNoteOff <= 0.15 then
        r.defer(finish)
      else
        restoreRoute()
      end
    end
    finish()
  end
end

r.defer(update)
