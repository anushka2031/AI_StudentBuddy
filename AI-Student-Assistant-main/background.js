// Load API keys from config.js (gitignored — never committed)
importScripts('config.js');

// ── API Keys & Model Config (loaded from config.js) ──
const GROQ_API_KEY = CONFIG.GROQ_API_KEY;
const GEMINI_API_KEY = CONFIG.GEMINI_API_KEY;
const GROQ_TEXT_MODEL = CONFIG.GROQ_TEXT_MODEL;
const GROQ_VISION_MODEL = CONFIG.GROQ_VISION_MODEL;

// ── Side Panel: Open on extension icon click (like Gemini) ──
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error("Side panel behavior error:", error));

// Setup context menus
chrome.runtime.onInstalled.addListener(() => {
  // Also set side panel behavior on install
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error) => console.error(error));

  chrome.contextMenus.create({
    id: "askAiSelection",
    title: "Ask AI about this selection",
    contexts: ["selection"]
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "askAiSelection") {
    const selectedText = info.selectionText;
    
    // Store the pending action
    await chrome.storage.local.set({ 
      pendingAction: {
        type: 'explain',
        text: selectedText
      }
    });

    chrome.action.setBadgeText({ text: "!" });
    chrome.action.setBadgeBackgroundColor({ color: "#6366f1" });

    // Open the side panel automatically so the user doesn't have to click
    try {
      await chrome.sidePanel.open({ tabId: tab.id });
    } catch (e) {
      console.error("Could not open side panel:", e);
    }
  }
});

// ── Groq API (Primary) ───────────────────────
async function callGroqApi(prompt, imageBase64 = null) {
  if (GROQ_API_KEY === "YOUR_GROQ_API_KEY_HERE") {
    throw new Error("Groq API key not configured — skipping to fallback.");
  }

  const endpoint = "https://api.groq.com/openai/v1/chat/completions";
  const model = imageBase64 ? GROQ_VISION_MODEL : GROQ_TEXT_MODEL;

  let messageContent;

  if (imageBase64) {
    const mimeType = imageBase64.startsWith('data:image/png') ? 'image/png' : 'image/jpeg';
    // Groq vision expects a data URL or a base64 string with prefix
    const imageUrl = imageBase64.startsWith('data:') ? imageBase64 : `data:${mimeType};base64,${imageBase64}`;
    messageContent = [
      { type: "text", text: prompt },
      { type: "image_url", image_url: { url: imageUrl } }
    ];
  } else {
    messageContent = prompt;
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${GROQ_API_KEY}`
    },
    body: JSON.stringify({
      model: model,
      messages: [{ role: "user", content: messageContent }],
      temperature: 0.7,
      max_tokens: 4096
    })
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Groq API Error: ${response.status} - ${errorBody}`);
  }

  const data = await response.json();

  try {
    return data.choices[0].message.content;
  } catch (e) {
    throw new Error("Failed to parse Groq response.");
  }
}

// ── Gemini API (Fallback) ────────────────────
async function callGeminiApi(prompt, imageBase64 = null) {
  if (GEMINI_API_KEY === "YOUR_GEMINI_API_KEY_HERE") {
    throw new Error("Developer: Please enter your Gemini API Key in background.js");
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${GEMINI_API_KEY}`;

  let contents = [];
  
  if (imageBase64) {
    // Determine mime type (default jpeg based on captureVisibleTab)
    const mimeType = imageBase64.startsWith('data:image/png') ? 'image/png' : 'image/jpeg';
    const base64Data = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    
    contents.push({
      role: "user",
      parts: [
        { text: prompt },
        { 
          inline_data: {
            mime_type: mimeType,
            data: base64Data
          }
        }
      ]
    });
  } else {
    contents.push({
      role: "user",
      parts: [{ text: prompt }]
    });
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ contents: contents })
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Gemini API Error: ${response.status} - ${errorBody}`);
  }

  const data = await response.json();
  
  try {
    return data.candidates[0].content.parts[0].text;
  } catch (e) {
    throw new Error("Failed to parse Gemini response.");
  }
}

// ── Unified AI Caller: Groq → Gemini ─────────
async function callAI(prompt, imageBase64 = null) {
  // Try Groq (primary) first
  try {
    const text = await callGroqApi(prompt, imageBase64);
    console.log("[AI] ✅ Groq responded successfully");
    return { text, provider: "groq" };
  } catch (groqError) {
    console.warn("[AI] ⚠️ Groq failed, falling back to Gemini:", groqError.message);
  }

  // Fallback to Gemini
  try {
    const text = await callGeminiApi(prompt, imageBase64);
    console.log("[AI] ✅ Gemini (fallback) responded successfully");
    return { text, provider: "gemini" };
  } catch (geminiError) {
    throw new Error(`All providers failed. Gemini: ${geminiError.message}`);
  }
}

// Message listener for popup/sidepanel calls
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "generateAI") {
    callAI(request.prompt, request.image)
      .then(result => sendResponse({ success: true, text: result.text, provider: result.provider }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    
    return true; // Keep the message channel open for async response
  }
  
  if (request.action === "captureScreen") {
    chrome.tabs.captureVisibleTab(null, {format: 'jpeg', quality: 80}, (dataUrl) => {
      if (chrome.runtime.lastError) {
         sendResponse({ success: false, error: chrome.runtime.lastError.message });
      } else {
         sendResponse({ success: true, dataUrl: dataUrl });
      }
    });
    return true; // Keep message channel open
  }

  if (request.action === "captureAndCrop") {
    const { x, y, w, h } = request.rect;
    chrome.tabs.captureVisibleTab(null, {format: 'jpeg', quality: 100}, async (dataUrl) => {
      if (chrome.runtime.lastError) {
         sendResponse({ success: false, error: chrome.runtime.lastError.message });
         return;
      }
      try {
        const responseData = await fetch(dataUrl);
        const blob = await responseData.blob();
        const bitmap = await createImageBitmap(blob);
        
        const canvas = new OffscreenCanvas(w, h);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, x, y, w, h, 0, 0, w, h);
        
        const croppedBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
        
        // Convert Blob to Base64 in Service Worker
        const arrayBuffer = await croppedBlob.arrayBuffer();
        let binary = '';
        const bytes = new Uint8Array(arrayBuffer);
        const len = bytes.byteLength;
        for (let i = 0; i < len; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        const base64Data = 'data:image/jpeg;base64,' + btoa(binary);

        chrome.storage.local.set({ pendingImageQuery: base64Data }, async () => {
             // Open side panel and notify it
             try {
               const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
               if (tab) {
                 await chrome.sidePanel.open({ tabId: tab.id });
               }
             } catch (e) {
               console.log("Side panel may already be open:", e);
             }
             sendResponse({ success: true });
        });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
    });
    return true; // Keep channel open for async processing
  }
});
