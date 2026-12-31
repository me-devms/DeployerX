// Start the real renderer in an empty, isolated workspace for UI tests.
require('electron').contextBridge.exposeInMainWorld('deployerx', {
  getSetup: async () => ({ setupComplete: true, mode: 'offline' }),
  listProjects: async () => ({ projects: [] }),
  resizeTerminal: () => {}
});
