-- Reset Global Sampler to off each time REAPER starts.
local toggle = loadfile(reaper.GetResourcePath() .. '/Scripts/Toggle Global Sampler Capture.lua')
if toggle then toggle('startup') end
