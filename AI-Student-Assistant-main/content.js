// Extract text content from the current page
function getPageContent() {
  const bodyText = document.body.innerText;

  // Clean up excessive whitespace
  const cleanedText = bodyText.replace(/\s+/g, ' ').trim();

  // Truncate to limit token context (approx 15000 chars is safe for most models without over-saturating context)
  const MAX_CHARS = 15000;
  if (cleanedText.length > MAX_CHARS) {
    return cleanedText.substring(0, MAX_CHARS) + '... [Content truncated]';
  }

  return cleanedText;
}

// Get highlighted selection
function getSelectedText() {
  return window.getSelection().toString().trim();
}

// Check for code blocks
function getCodeBlocks() {
  const codes = document.querySelectorAll('pre, code');
  let codeText = '';
  codes.forEach(c => {
    codeText += c.innerText + '\n\n';
  });
  return codeText.substring(0, 10000); // Truncate just in case
}

// Crop Logic
let overlayDiv = null;
let selectionBox = null;
let startX, startY;

function startCropMode() {
  if (overlayDiv) return;

  overlayDiv = document.createElement('div');
  Object.assign(overlayDiv.style, {
    position: 'fixed', top: '0', left: '0', width: '100vw', height: '100vh',
    backgroundColor: 'rgba(0,0,0,0.4)', zIndex: '2147483647', cursor: 'crosshair'
  });

  selectionBox = document.createElement('div');
  Object.assign(selectionBox.style, {
    position: 'absolute', border: '2px dashed #fff', backgroundColor: 'rgba(255,255,255,0.1)',
    display: 'none', pointerEvents: 'none'
  });
  overlayDiv.appendChild(selectionBox);
  document.body.appendChild(overlayDiv);

  overlayDiv.addEventListener('mousedown', (e) => {
    startX = e.clientX; startY = e.clientY;
    selectionBox.style.left = startX + 'px';
    selectionBox.style.top = startY + 'px';
    selectionBox.style.width = '0px';
    selectionBox.style.height = '0px';
    selectionBox.style.display = 'block';
  });

  overlayDiv.addEventListener('mousemove', (e) => {
    if (selectionBox.style.display === 'block') {
      const currentX = e.clientX; const currentY = e.clientY;
      selectionBox.style.left = Math.min(startX, currentX) + 'px';
      selectionBox.style.top = Math.min(startY, currentY) + 'px';
      selectionBox.style.width = Math.abs(currentX - startX) + 'px';
      selectionBox.style.height = Math.abs(currentY - startY) + 'px';
    }
  });

  overlayDiv.addEventListener('mouseup', (e) => {
    const rect = {
      x: parseInt(selectionBox.style.left), y: parseInt(selectionBox.style.top),
      w: parseInt(selectionBox.style.width), h: parseInt(selectionBox.style.height)
    };

    // Calculate device pixel ratio adjustment because captureVisibleTab grabs actual physical pixels
    const dpr = window.devicePixelRatio;
    const cropRect = {
      x: rect.x * dpr, y: rect.y * dpr, w: Math.max(1, rect.w * dpr), h: Math.max(1, rect.h * dpr)
    };

    document.body.removeChild(overlayDiv);
    overlayDiv = null;

    // Send to background to capture
    chrome.runtime.sendMessage({ action: "captureAndCrop", rect: cropRect }, (res) => {
      if (chrome.runtime.lastError) {
        console.error("Communication error", chrome.runtime.lastError.message);
        return;
      }
      if (res && res.success) {
        injectSidebar();
      }
    });
  });
}

function injectSidebar() {
  if (document.getElementById('ai-student-sidebar')) return;
  const iframe = document.createElement('iframe');
  iframe.id = 'ai-student-sidebar';
  // Pass ?sidebar=1 so popup.js knows it is in sidebar mode
  iframe.src = chrome.runtime.getURL('popup.html') + '?sidebar=1';
  Object.assign(iframe.style, {
    position: 'fixed', bottom: '20px', right: '20px', width: '380px', height: '600px',
    border: 'none', borderRadius: '12px', zIndex: '2147483647',
    boxShadow: '0 10px 30px rgba(0,0,0,0.5)', backgroundColor: '#0f172a',
    colorScheme: 'normal'
  });
  document.body.appendChild(iframe);
}

// Listen for requests from background or popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "getPageContent") {
    sendResponse({ content: getPageContent() });
  } else if (request.action === "getSelectedText") {
    sendResponse({ content: getSelectedText() });
  } else if (request.action === "startCropMode") {
    startCropMode();
    sendResponse({ started: true });
  } else if (request.action === "removeSidebar") {
    const iframe = document.getElementById('ai-student-sidebar');
    if (iframe) iframe.parentNode.removeChild(iframe);
    sendResponse({ done: true });
  }
  return false;
});
