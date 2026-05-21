document.addEventListener('DOMContentLoaded', async () => {
  const chatContainer = document.getElementById('chat-container');
  const chatMessages = document.getElementById('chat-messages');
  const chatInput = document.getElementById('chat-input');
  const sendBtn = document.getElementById('send-btn');
  const loading = document.getElementById('loading');
  
  const actionExplain = document.getElementById('action-explain');
  const actionSummarize = document.getElementById('action-summarize');
  const actionVision = document.getElementById('action-vision');
  const closeSidebarBtn = document.getElementById('close-sidebar');

  // Detect sidebar mode via URL param (?sidebar=1)
  const isSidebar = new URLSearchParams(window.location.search).get('sidebar') === '1';
  if (isSidebar && closeSidebarBtn) {
      closeSidebarBtn.classList.remove('hidden');
      closeSidebarBtn.addEventListener('click', async () => {
          // Ask background to relay the remove-sidebar command to the content script
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          chrome.tabs.sendMessage(tab.id, { action: "removeSidebar" });
      });
  }

  // Load state
  const storage = await chrome.storage.local.get(['chatHistory', 'pendingAction', 'pendingImageQuery']);
  let chatHistory = storage.chatHistory || [];

  renderHistory();
  checkPendingActions(storage.pendingAction);
  checkPendingImage(storage.pendingImageQuery);

  // Render History
  function renderHistory() {
    // Clear everything except first child (system msg)
    const sysMsg = chatMessages.firstElementChild;
    chatMessages.innerHTML = '';
    chatMessages.appendChild(sysMsg);
    
    chatHistory.forEach(msg => {
      appendMessage(msg.role, msg.text, false);
    });
    scrollToBottom();
  }

  function appendMessage(role, text, save = true) {
    const div = document.createElement('div');
    div.className = `message ${role}`;
    
    if (typeof marked !== 'undefined') {
       div.innerHTML = marked.parse(text);
    } else {
       div.innerHTML = text.replace(/\n/g, '<br/>');
    }
    
    chatMessages.appendChild(div);
    scrollToBottom();

    if (save) {
      chatHistory.push({ role, text });
      chrome.storage.local.set({ chatHistory });
    }
  }

  function scrollToBottom() {
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  // Pending actions (from context menu)
  async function checkPendingActions(action) {
    if (action) {
      // Clear pending action
      await chrome.storage.local.remove('pendingAction');
      chrome.action.setBadgeText({ text: "" });
      
      if (action.type === 'explain') {
        processPrompt(`Explain this text in simple terms suitable for a student:\\n\\n"${action.text}"`);
      }
    }
  }

  // Pending Image Crop
  async function checkPendingImage(base64Image) {
    if (base64Image) {
        await chrome.storage.local.remove('pendingImageQuery');
        processPrompt(`Analyze this cropped screenshot. What is it?`, base64Image);
    }
  }

  // Helper to execute script on active tab
  async function getActiveTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab;
  }

  // Send Prompt to Background
  async function processPrompt(prompt, imageBase64 = null) {
    loading.classList.remove('hidden');
    appendMessage('user', prompt);

    try {
      const response = await new Promise((resolve) => {
        chrome.runtime.sendMessage({
          action: "generateAI",
          prompt: prompt,
          image: imageBase64
        }, (res) => {
           if (chrome.runtime.lastError) {
               resolve({ success: false, error: "Communication Error: " + chrome.runtime.lastError.message });
           } else {
               resolve(res);
           }
        });
      });

      loading.classList.add('hidden');

      if (response && response.success) {
         appendMessage('ai', response.text);
      } else {
         appendMessage('ai', `Error: ${response ? response.error : 'Unknown Error'}`);
      }
    } catch(err) {
      loading.classList.add('hidden');
      appendMessage('ai', `System Error: ${err.message}`);
    }
  }

  // Handle Input Chat
  async function handleSend() {
    const text = chatInput.value.trim();
    if (!text) return;
    chatInput.value = '';
    
    const tab = await getActiveTab();
    if (!tab.url.startsWith('chrome://')) {
        chrome.tabs.sendMessage(tab.id, { action: "getPageContent" }, (res) => {
            if (chrome.runtime.lastError) {
               processPrompt(`User Question: ${text}`);
               return;
            }
            const pageContent = res && res.content ? res.content : '';
            // Detect if page content looks like a coding problem
            const isCodePage = pageContent.includes('Input') && pageContent.includes('Output') ||
                               pageContent.includes('function') || pageContent.includes('algorithm');
            let prompt;
            if (isCodePage) {
               prompt = `You are a helpful coding tutor. The student is viewing this programming problem or code page. ` +
                        `Help them understand and solve the problem by explaining the approach, giving hints, and providing well-commented code examples where appropriate. ` +
                        `Page content:\n${pageContent}\n\nStudent question: ${text}`;
            } else {
               let context = pageContent ? `\n\n--- Context from current webpage ---\n${pageContent}` : '';
               prompt = `User Question: ${text}${context}`;
            }
            processPrompt(prompt);
        });
    } else {
        processPrompt(`User Question: ${text}`);
    }
  }

  sendBtn.addEventListener('click', handleSend);
  chatInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  });

  // Action Buttons
  actionExplain.addEventListener('click', async () => {
    const tab = await getActiveTab();
    chrome.tabs.sendMessage(tab.id, { action: "getSelectedText" }, (res) => {
      if (chrome.runtime.lastError) {
         appendMessage('system', 'Cannot connect to this webpage. Please refresh the page or try on a normal website.');
         return;
      }
      const selection = res && res.content ? res.content : '';
      if (selection) {
        processPrompt(`Explain this text simply:\n\n"${selection}"`);
      } else {
        appendMessage('system', 'Please select some text on the web page first, then click Explain.');
      }
    });
  });

  actionSummarize.addEventListener('click', async () => {
    const tab = await getActiveTab();
    chrome.tabs.sendMessage(tab.id, { action: "getPageContent" }, (res) => {
      if (chrome.runtime.lastError) {
         appendMessage('system', 'Cannot connect to this webpage. Please refresh the page or try on a normal website.');
         return;
      }
      const content = res && res.content ? res.content : '';
      if (content) {
        processPrompt(`Provide a short summary and key bullet points for this text:\n\n"${content}"`);
      } else {
        appendMessage('system', 'Could not read page content.');
      }
    });
  });

  actionVision.addEventListener('click', async () => {
    const tab = await getActiveTab();
    chrome.tabs.sendMessage(tab.id, { action: "startCropMode" }, () => {
        if (chrome.runtime.lastError) {
             appendMessage('system', 'Crop is disabled here! Please use a standard webpage (like Wikipedia), and make sure you have refreshed the page since installing the extension.');
             return;
        }
        // Close the original popup so the user can see the screen to crop
        if (!window.self.frameElement) {
            window.close();
        }
    });
  });
});
