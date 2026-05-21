/**
 * AI Student Assistant — Side Panel Script
 * Handles chat, quick actions, TTS speak-aloud, code help,
 * and AI communication within Chrome's native side panel.
 */
document.addEventListener('DOMContentLoaded', async () => {
  const chatMessages = document.getElementById('chat-messages');
  const chatInput = document.getElementById('chat-input');
  const sendBtn = document.getElementById('send-btn');
  const loading = document.getElementById('loading');
  const clearChatBtn = document.getElementById('clear-chat');

  const actionExplain = document.getElementById('action-explain');
  const actionSummarize = document.getElementById('action-summarize');
  const actionCode = document.getElementById('action-code');
  const actionVision = document.getElementById('action-vision');

  // ── TTS State ──────────────────────────────
  let isSpeaking = false;
  let currentUtterance = null;

  // Load saved chat history
  const storage = await chrome.storage.local.get(['chatHistory', 'pendingAction', 'pendingImageQuery']);
  let chatHistory = storage.chatHistory || [];

  renderHistory();
  checkPendingActions(storage.pendingAction);
  checkPendingImage(storage.pendingImageQuery);

  // Auto-resize textarea
  chatInput.addEventListener('input', () => {
    chatInput.style.height = 'auto';
    chatInput.style.height = Math.min(chatInput.scrollHeight, 120) + 'px';
  });

  // ── Render History ──────────────────────────
  function renderHistory() {
    // Keep the welcome card if no history
    const welcomeCard = chatMessages.querySelector('.welcome-card');
    chatMessages.innerHTML = '';

    if (chatHistory.length === 0 && welcomeCard) {
      chatMessages.appendChild(welcomeCard);
    } else {
      chatHistory.forEach(msg => {
        appendMessage(msg.role, msg.text, false);
      });
    }
    scrollToBottom();
  }

  // ── Append Message ──────────────────────────
  function appendMessage(role, text, save = true) {
    // Remove welcome card on first message
    const welcomeCard = chatMessages.querySelector('.welcome-card');
    if (welcomeCard) welcomeCard.remove();

    const div = document.createElement('div');
    div.className = `message ${role}`;

    if (typeof marked !== 'undefined') {
      div.innerHTML = marked.parse(text);
    } else {
      div.innerHTML = text.replace(/\n/g, '<br/>');
    }

    // Add action bar for AI messages (speak + copy)
    if (role === 'ai') {
      const actionBar = document.createElement('div');
      actionBar.className = 'msg-actions';

      // Speak button
      const speakBtn = document.createElement('button');
      speakBtn.className = 'msg-action-btn speak-btn';
      speakBtn.title = 'Speak aloud';
      speakBtn.innerHTML = '🔊';
      speakBtn.addEventListener('click', () => speakText(text, speakBtn));
      actionBar.appendChild(speakBtn);

      // Copy entire response
      const copyBtn = document.createElement('button');
      copyBtn.className = 'msg-action-btn copy-msg-btn';
      copyBtn.title = 'Copy response';
      copyBtn.innerHTML = '📋';
      copyBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(text).then(() => {
          copyBtn.innerHTML = '✅';
          setTimeout(() => { copyBtn.innerHTML = '📋'; }, 1500);
        });
      });
      actionBar.appendChild(copyBtn);

      div.appendChild(actionBar);

      // Add copy buttons to all code blocks inside this message
      addCopyToCodeBlocks(div);
    }

    chatMessages.appendChild(div);
    scrollToBottom();

    if (save) {
      chatHistory.push({ role, text });
      chrome.storage.local.set({ chatHistory });
    }
  }

  // ── Copy buttons on code blocks ─────────────
  function addCopyToCodeBlocks(messageDiv) {
    const preBlocks = messageDiv.querySelectorAll('pre');
    preBlocks.forEach(pre => {
      pre.style.position = 'relative';
      const btn = document.createElement('button');
      btn.className = 'code-copy-btn';
      btn.textContent = 'Copy';
      btn.addEventListener('click', () => {
        const code = pre.querySelector('code');
        const text = code ? code.textContent : pre.textContent;
        navigator.clipboard.writeText(text).then(() => {
          btn.textContent = 'Copied!';
          btn.classList.add('copied');
          setTimeout(() => {
            btn.textContent = 'Copy';
            btn.classList.remove('copied');
          }, 1500);
        });
      });
      pre.appendChild(btn);
    });
  }

  // ── TTS: Speak Text ─────────────────────────
  function speakText(text, btn) {
    // If already speaking the same text, stop
    if (isSpeaking) {
      stopSpeaking();
      return;
    }

    // Strip markdown for cleaner speech
    const cleanText = text
      .replace(/```[\s\S]*?```/g, ' code block omitted ')   // skip code blocks
      .replace(/`([^`]+)`/g, '$1')                          // inline code
      .replace(/#{1,6}\s*/g, '')                             // headings
      .replace(/\*\*([^*]+)\*\*/g, '$1')                     // bold
      .replace(/\*([^*]+)\*/g, '$1')                         // italic
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')               // links
      .replace(/[-*+]\s/g, '')                                // list markers
      .replace(/\n{2,}/g, '. ')                              // paragraph breaks → pause
      .replace(/\n/g, ' ')
      .trim();

    if (!cleanText) return;

    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;

    // Try to pick a good English voice
    const voices = speechSynthesis.getVoices();
    const preferred = voices.find(v => v.name.includes('Google') && v.lang.startsWith('en'))
      || voices.find(v => v.lang.startsWith('en-US'))
      || voices.find(v => v.lang.startsWith('en'));
    if (preferred) utterance.voice = preferred;

    utterance.onstart = () => {
      isSpeaking = true;
      btn.innerHTML = '⏹️';
      btn.classList.add('speaking');
      showStopSpeakingFAB();
    };

    utterance.onend = () => {
      isSpeaking = false;
      currentUtterance = null;
      btn.innerHTML = '🔊';
      btn.classList.remove('speaking');
      hideStopSpeakingFAB();
    };

    utterance.onerror = () => {
      isSpeaking = false;
      currentUtterance = null;
      btn.innerHTML = '🔊';
      btn.classList.remove('speaking');
      hideStopSpeakingFAB();
    };

    currentUtterance = utterance;
    speechSynthesis.speak(utterance);
  }

  function stopSpeaking() {
    speechSynthesis.cancel();
    isSpeaking = false;
    currentUtterance = null;
    // Reset all speak buttons
    document.querySelectorAll('.speak-btn').forEach(b => {
      b.innerHTML = '🔊';
      b.classList.remove('speaking');
    });
    hideStopSpeakingFAB();
  }

  // ── Floating Stop Button (appears during TTS) ──
  function showStopSpeakingFAB() {
    let fab = document.getElementById('stop-speak-fab');
    if (!fab) {
      fab = document.createElement('button');
      fab.id = 'stop-speak-fab';
      fab.className = 'stop-speak-fab';
      fab.innerHTML = '⏹️ Stop Speaking';
      fab.addEventListener('click', stopSpeaking);
      document.body.appendChild(fab);
    }
    fab.classList.remove('hidden');
    requestAnimationFrame(() => fab.classList.add('visible'));
  }

  function hideStopSpeakingFAB() {
    const fab = document.getElementById('stop-speak-fab');
    if (fab) {
      fab.classList.remove('visible');
      setTimeout(() => fab.classList.add('hidden'), 250);
    }
  }

  // Pre-load voices (Chrome fires voiceschanged asynchronously)
  if (speechSynthesis.getVoices().length === 0) {
    speechSynthesis.addEventListener('voiceschanged', () => { }, { once: true });
  }

  function scrollToBottom() {
    requestAnimationFrame(() => {
      chatMessages.scrollTop = chatMessages.scrollHeight;
    });
  }

  // ── Pending Actions (from context menu) ─────
  async function checkPendingActions(action) {
    if (action) {
      await chrome.storage.local.remove('pendingAction');
      chrome.action.setBadgeText({ text: "" });

      if (action.type === 'explain') {
        processPrompt(`Explain this text in simple terms suitable for a student:\n\n"${action.text}"`);
      }
    }
  }

  // ── Pending Image Crop ──────────────────────
  async function checkPendingImage(base64Image) {
    if (base64Image) {
      await chrome.storage.local.remove('pendingImageQuery');
      processPrompt(`Analyze this cropped screenshot. What is it?`, base64Image);
    }
  }

  // ── Get Active Tab ──────────────────────────
  async function getActiveTab() {
    // Side panel may not always see currentWindow correctly, try lastFocusedWindow as fallback
    let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) {
      [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    }
    return tab;
  }

  // ── Ensure content script is injected ───────
  async function ensureContentScript(tabId) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tabId },
        files: ['content.js']
      });
    } catch (e) {
      // May fail on chrome:// or other restricted pages — that's ok
      console.log('Could not inject content script:', e.message);
    }
  }

  // ── Send message to tab with auto-inject fallback ──
  function sendTabMessage(tabId, message) {
    return new Promise((resolve) => {
      chrome.tabs.sendMessage(tabId, message, async (res) => {
        if (chrome.runtime.lastError) {
          // Content script not loaded — inject it and retry once
          await ensureContentScript(tabId);
          // Small delay to let the script initialize
          await new Promise(r => setTimeout(r, 200));
          chrome.tabs.sendMessage(tabId, message, (retryRes) => {
            if (chrome.runtime.lastError) {
              resolve({ error: chrome.runtime.lastError.message });
            } else {
              resolve(retryRes || {});
            }
          });
        } else {
          resolve(res || {});
        }
      });
    });
  }

  // ── System prompts ─────────────────────────
  const CODING_SYSTEM_PROMPT =
    `You are an expert coding tutor and software engineer. The student needs help with programming. ` +
    `Follow these rules:\n` +
    `1. Always provide complete, working, well-commented code examples.\n` +
    `2. Explain the approach and algorithm BEFORE showing code.\n` +
    `3. Use clear variable names and add inline comments explaining each step.\n` +
    `4. If the question involves a coding problem (like from LeetCode, HackerRank, etc.), provide:\n` +
    `   - Problem analysis and approach\n` +
    `   - Time & space complexity\n` +
    `   - Complete solution code\n` +
    `   - Example walkthrough\n` +
    `5. Support all programming languages — default to C++ unless the student specifies otherwise.\n` +
    `6. For debugging questions, identify the bug, explain why it happens, and show the fix.\n`;

  // ── Process Prompt → Send to Background ─────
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
        // Show provider badge on the last AI message
        if (response.provider) {
          const lastMsg = chatMessages.querySelector('.message.ai:last-child');
          if (lastMsg) {
            const badge = document.createElement('div');
            badge.className = `provider-badge provider-${response.provider}`;
            badge.textContent = response.provider === 'groq' ? '⚡ Groq' : '✦ Gemini';
            // Insert badge before the action bar
            const actionBar = lastMsg.querySelector('.msg-actions');
            if (actionBar) {
              lastMsg.insertBefore(badge, actionBar);
            } else {
              lastMsg.appendChild(badge);
            }
          }
        }
      } else {
        appendMessage('ai', `Error: ${response ? response.error : 'Unknown Error'}`);
      }
    } catch (err) {
      loading.classList.add('hidden');
      appendMessage('ai', `System Error: ${err.message}`);
    }
  }

  // ── Handle Send ─────────────────────────────
  async function handleSend() {
    const text = chatInput.value.trim();
    if (!text) return;
    chatInput.value = '';
    chatInput.style.height = 'auto';

    // Detect if the user is asking a coding question
    const codingKeywords = /\b(code|program|function|algorithm|bug|error|debug|implement|solve|leetcode|hackerrank|syntax|compile|runtime|array|loop|recursion|sort|search|class|method|api|html|css|javascript|python|java|c\+\+|sql|react|node|express)\b/i;
    const isCodingQuestion = codingKeywords.test(text);

    const tab = await getActiveTab();
    if (!tab || tab.url.startsWith('chrome://')) {
      if (isCodingQuestion) {
        processPrompt(`${CODING_SYSTEM_PROMPT}\n\nStudent question: ${text}`);
      } else {
        processPrompt(`User Question: ${text}`);
      }
      return;
    }

    const res = await sendTabMessage(tab.id, { action: "getPageContent" });
    if (res.error) {
      if (isCodingQuestion) {
        processPrompt(`${CODING_SYSTEM_PROMPT}\n\nStudent question: ${text}`);
      } else {
        processPrompt(`User Question: ${text}`);
      }
      return;
    }
    const pageContent = res.content || '';
    // Detect if page content looks like a coding problem
    const isCodePage = (pageContent.includes('Input') && pageContent.includes('Output')) ||
      pageContent.includes('function') || pageContent.includes('algorithm') ||
      pageContent.includes('class Solution') || pageContent.includes('def ') ||
      pageContent.includes('Example') && pageContent.includes('Constraints');
    let prompt;
    if (isCodePage || isCodingQuestion) {
      prompt = `${CODING_SYSTEM_PROMPT}\n` +
        `Page content:\n${pageContent}\n\nStudent question: ${text}`;
    } else {
      let context = pageContent ? `\n\n--- Context from current webpage ---\n${pageContent}` : '';
      prompt = `User Question: ${text}${context}`;
    }
    processPrompt(prompt);
  }

  // ── Event Listeners ─────────────────────────
  sendBtn.addEventListener('click', handleSend);

  chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  });

  // Clear Chat
  clearChatBtn.addEventListener('click', async () => {
    // Stop any TTS
    stopSpeaking();
    chatHistory = [];
    await chrome.storage.local.remove('chatHistory');
    chatMessages.innerHTML = '';
    // Re-add welcome card
    const card = document.createElement('div');
    card.className = 'welcome-card';
    card.innerHTML = `
      <div class="welcome-icon">✨</div>
      <h3>Welcome!</h3>
      <p>I'm your AI study buddy. Ask questions, get coding help with full code generation, explain highlighted text, or capture screenshots. Tap 🔊 on any reply to hear it aloud!</p>
    `;
    chatMessages.appendChild(card);
  });

  // ── Quick Action: Explain ───────────────────
  actionExplain.addEventListener('click', async () => {
    const tab = await getActiveTab();
    if (!tab || tab.url.startsWith('chrome://')) {
      appendMessage('system', 'This action is not available on Chrome internal pages.');
      return;
    }
    const res = await sendTabMessage(tab.id, { action: "getSelectedText" });
    if (res.error) {
      appendMessage('system', 'Cannot connect to this webpage. Please refresh the page or try on a normal website.');
      return;
    }
    const selection = res.content || '';
    if (selection) {
      processPrompt(`Explain this text simply:\n\n"${selection}"`);
    } else {
      appendMessage('system', 'Please select some text on the web page first, then click Explain.');
    }
  });

  // ── Quick Action: Summarize ─────────────────
  actionSummarize.addEventListener('click', async () => {
    const tab = await getActiveTab();
    if (!tab || tab.url.startsWith('chrome://')) {
      appendMessage('system', 'This action is not available on Chrome internal pages.');
      return;
    }
    const res = await sendTabMessage(tab.id, { action: "getPageContent" });
    if (res.error) {
      appendMessage('system', 'Cannot connect to this webpage. Please refresh the page or try on a normal website.');
      return;
    }
    const content = res.content || '';
    if (content) {
      processPrompt(`Provide a short summary and key bullet points for this text:\n\n"${content}"`);
    } else {
      appendMessage('system', 'Could not read page content.');
    }
  });

  // ── Quick Action: Code Help ─────────────────
  actionCode.addEventListener('click', async () => {
    const tab = await getActiveTab();

    // Try to grab page content if available
    let pageContent = '';
    if (tab && !tab.url.startsWith('chrome://')) {
      const res = await sendTabMessage(tab.id, { action: "getPageContent" });
      if (!res.error) {
        pageContent = res.content || '';
      }
    }

    // Also check for selected text (user may have highlighted code)
    let selectedCode = '';
    if (tab && !tab.url.startsWith('chrome://')) {
      const selRes = await sendTabMessage(tab.id, { action: "getSelectedText" });
      if (!selRes.error) {
        selectedCode = selRes.content || '';
      }
    }

    if (selectedCode) {
      processPrompt(
        `${CODING_SYSTEM_PROMPT}\n` +
        `The student has selected this code or problem text:\n\`\`\`\n${selectedCode}\n\`\`\`\n\n` +
        `Analyze this code. If it's a problem statement, provide a complete solution. ` +
        `If it's existing code, review it, identify any bugs or improvements, and provide an optimized version.`
      );
    } else if (pageContent) {
      processPrompt(
        `${CODING_SYSTEM_PROMPT}\n` +
        `The student is viewing this page:\n${pageContent}\n\n` +
        `If this is a coding problem, provide a complete, well-commented solution with approach explanation and complexity analysis. ` +
        `If this is documentation or a tutorial, provide a clear summary with working code examples.`
      );
    } else {
      // No page context — prompt the user
      appendMessage('system', 'Type your coding question below, or navigate to a coding problem page and click Code Help again!');
      chatInput.focus();
      chatInput.placeholder = 'Describe your coding problem or paste code here...';
    }
  });

  // ── Quick Action: Vision / Screen Capture ───
  actionVision.addEventListener('click', async () => {
    const tab = await getActiveTab();
    if (!tab || tab.url.startsWith('chrome://')) {
      appendMessage('system', 'Screen capture is not available on Chrome internal pages.');
      return;
    }
    const res = await sendTabMessage(tab.id, { action: "startCropMode" });
    if (res.error) {
      appendMessage('system', 'Crop is disabled here! Please use a standard webpage and refresh the page.');
      return;
    }
    // Side panel stays open — user can crop and it'll appear here
  });

  // ── Listen for updates from background ──────
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'imageReady') {
      // An image was cropped; re-check pending image
      chrome.storage.local.get('pendingImageQuery', (data) => {
        if (data.pendingImageQuery) {
          checkPendingImage(data.pendingImageQuery);
        }
      });
    }
  });
});
