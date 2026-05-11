const consoleDiv = document.getElementById('console');
let currentIP = '';

document.getElementById('startBtn').addEventListener('click', async () => {
  const result = await window.electronAPI.startServer();
  addLog(result);
});

document.getElementById('stopBtn').addEventListener('click', async () => {
  const result = await window.electronAPI.stopServer();
  addLog(result);
});

window.electronAPI.onLog((log) => {
  addLog(log);
});

window.electronAPI.onIP((ip) => {
  currentIP = `${ip}`;

  document.getElementById('ip').innerText =
    `Server IP: ${currentIP}`;
});

document.getElementById('copyBtn').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(currentIP);

    addLog('IP copied to clipboard\n');
  } catch {
    addLog('Failed to copy IP\n');
  }
});

function addLog(text) {
  consoleDiv.innerText += text;
  consoleDiv.scrollTop = consoleDiv.scrollHeight;
}