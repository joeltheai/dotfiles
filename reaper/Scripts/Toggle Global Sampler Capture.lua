-- @description Toggle Global Sampler capture
-- @version 1.2
local startup = ... == "startup"
local r = reaper
local master = r.GetMasterTrack(0)
local monitoringFX = 0x1000000

for slot = 0, r.TrackFX_GetRecCount(master) - 1 do
  local index = monitoringFX + slot
  local ok, ident = r.TrackFX_GetNamedConfigParm(master, index, 'fx_ident')
  if ok and ident:match('BirdBird_Global Sampler%.jsfx$') then
    local wasEnabled = r.TrackFX_GetEnabled(master, index)
    local enable = not startup and not wasEnabled
    r.gmem_attach('BB_Sampler')
    r.gmem_write(10, 0) -- Stop any buffer preview.
    r.gmem_write(13, enable and 0 or 1)
    if enable ~= wasEnabled then r.TrackFX_SetEnabled(master, index, enable) end
    if startup then return end
    local _, _, section, command = r.get_action_context()
    if command > 0 then
      r.SetToggleCommandState(section, command, enable and 1 or 0)
      r.RefreshToolbar2(section, command)
    end
    local x, y = r.GetMousePosition()
    r.TrackCtl_SetToolTip(enable and 'Global Sampler: capture on' or 'Global Sampler: capture off', x + 12, y + 18, true)
    return
  end
end

if not startup then
  r.MB('Add BirdBird’s Global Sampler JSFX to View → Monitoring FX.', 'Global Sampler', 0)
end
