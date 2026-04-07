// State & constants
let hfApiKey = localStorage.getItem('hf_api_key') || '';
let hfChatHistory = [];
const HF_MODEL = 'openai/gpt-oss-120b';
const HF_API_BASE = 'https://router.huggingface.co/v1/chat/completions';
const FLUX_MODEL = 'black-forest-labs/FLUX.1-schnell';
const FLUX_API_URL = `https://router.huggingface.co/hf-inference/models/${FLUX_MODEL}`;

// Initialize Supabase Client
let supabaseClient = null;
if (window.ENV && window.ENV.SUPABASE_URL && window.ENV.SUPABASE_ANON_KEY) {
  // Try initializing, won't crash if supabase object is available from CDN
  if (typeof supabase !== 'undefined') {
    supabaseClient = supabase.createClient(window.ENV.SUPABASE_URL, window.ENV.SUPABASE_ANON_KEY);
  }
}

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
  // Populate API key input if exists
  if (hfApiKey) {
    document.getElementById('hf-api-key').value = hfApiKey;
  }

  // Configure marked.js
  if (window.marked) {
    marked.setOptions({
      breaks: true,
      gfm: true
    });
  }

  setupEventListeners();

  if (supabaseClient) {
    await loadChatHistory();
  }
});

async function loadChatHistory() {
  try {
    const { data, error } = await supabaseClient
      .from('chat_messages')
      .select('*')
      .order('created_at', { ascending: true });
      
    if (error) throw error;
    
    if (data && data.length > 0) {
      // Clear initial welcome message
      document.getElementById('hf-messages').innerHTML = '';
      hfChatHistory = [];
      
      data.forEach(msg => {
        appendMessage(msg.role, msg.content);
        hfChatHistory.push({ role: msg.role, content: msg.content });
      });
    }
  } catch (error) {
    console.error('Error loading chat history:', error);
    showNotification('Failed to load chat history from Supabase', 'error');
  }
}

async function saveChatMessage(role, content) {
  if (!supabaseClient) return;
  
  try {
    const { error } = await supabaseClient
      .from('chat_messages')
      .insert([
        { role: role, content: content }
      ]);
      
    if (error) throw error;
  } catch (error) {
    console.error('Error saving chat message:', error);
  }
}

function setupEventListeners() {
  // Sidebar navigation logic
  const navItems = document.querySelectorAll('.nav-item');
  const viewContainers = document.querySelectorAll('.view-container');

  navItems.forEach(btn => {
    btn.addEventListener('click', () => {
      // Remove active from all
      navItems.forEach(item => item.classList.remove('active'));
      viewContainers.forEach(view => {
        view.classList.remove('active');
        view.classList.add('hidden');
      });

      // Add to clicked
      btn.classList.add('active');
      const targetId = btn.getAttribute('data-target');
      const targetView = document.getElementById(targetId);
      if (targetView) {
        targetView.classList.remove('hidden');
        // Small delay to ensure display:none is removed before animation
        setTimeout(() => {
          targetView.classList.add('active');
        }, 10);
      }
    });
  });

  // HF Key save
  document.getElementById('save-hf-key').addEventListener('click', () => {
    const key = document.getElementById('hf-api-key').value.trim();
    if (!key) {
      showNotification('Please enter a valid API key', 'error');
      return;
    }
    hfApiKey = key;
    localStorage.setItem('hf_api_key', key);
    showNotification('API Key saved securely!', 'success');
  });

  // GPT-OSS-120B Chat logic
  const hfInput = document.getElementById('hf-user-input');
  const hfSendBtn = document.getElementById('hf-send-btn');
  const hfClearBtn = document.getElementById('clear-hf-chat');

  hfInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendHfMessage();
    }
  });

  hfInput.addEventListener('input', () => {
    hfInput.style.height = 'auto';
    hfInput.style.height = `${Math.min(hfInput.scrollHeight, 150)}px`;
  });

  hfSendBtn.addEventListener('click', sendHfMessage);

  hfClearBtn.addEventListener('click', async () => {
    hfChatHistory = [];
    const messagesContainer = document.getElementById('hf-messages');
    messagesContainer.innerHTML = `
      <div class="message assistant">
        <div class="message-content">
          <p>🗑️ Chat cleared!</p>
        </div>
      </div>
    `;

    if (supabaseClient) {
      // Delete all messages from supabase by adding a condition that's always true
      const { error } = await supabaseClient
        .from('chat_messages')
        .delete()
        .neq('role', 'none'); // Deletes everything
      if (error) console.error('Error deleting from Supabase:', error);
    }
    
    showNotification('Chat history cleared', 'success');
  });

  // Image Generation logic
  const imgGenerateBtn = document.getElementById('img-generate-btn');
  const imgPromptInput = document.getElementById('img-prompt');

  imgGenerateBtn.addEventListener('click', generateImage);
  imgPromptInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.ctrlKey) {
      e.preventDefault();
      generateImage();
    }
  });
}

async function sendHfMessage() {
  const hfInput = document.getElementById('hf-user-input');
  const text = hfInput.value.trim();

  if (!text) return;
  if (!hfApiKey) {
    showNotification('Please save your HF API Token first', 'error');
    return;
  }

  const messagesContainer = document.getElementById('hf-messages');

  // Append user bubble
  appendMessage('user', text);
  hfChatHistory.push({ role: 'user', content: text });
  saveChatMessage('user', text);

  // Clear input
  hfInput.value = '';
  hfInput.style.height = 'auto';

  // Show loading indicator
  const loadingDiv = document.createElement('div');
  loadingDiv.className = 'typing';
  loadingDiv.id = 'hf-loading';
  loadingDiv.innerHTML = `<span></span><span></span><span></span>`;
  messagesContainer.appendChild(loadingDiv);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;

  try {
    const reply = await callHfApi(hfChatHistory);
    // Remove loading
    const loader = document.getElementById('hf-loading');
    if (loader) loader.remove();

    // Append assistant response
    appendMessage('assistant', reply);
    hfChatHistory.push({ role: 'assistant', content: reply });
    saveChatMessage('assistant', reply);
  } catch (error) {
    const loader = document.getElementById('hf-loading');
    if (loader) loader.remove();
    appendMessage('assistant', `**Error:** ${error.message}`);
    showNotification(error.message, 'error');
  }
}

function appendMessage(role, content) {
  const messagesContainer = document.getElementById('hf-messages');
  const wrapper = document.createElement('div');
  wrapper.className = `message ${role}`;

  const inner = document.createElement('div');
  inner.className = 'message-content';

  if (role === 'assistant') {
    inner.innerHTML = marked.parse(content);
    // Apply syntax highlighting
    inner.querySelectorAll('pre code').forEach((block) => {
      Prism.highlightElement(block);
    });
  } else {
    // Prevent XSS for user input by creating text node, or escape html
    const p = document.createElement('p');
    p.textContent = content;
    inner.appendChild(p);
  }

  wrapper.appendChild(inner);
  messagesContainer.appendChild(wrapper);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

async function callHfApi(history) {
  const messages = [
    { role: 'system', content: 'You are an intelligent, helpful AI assistant running on Hugging Face.' },
    ...history
  ];

  const res = await fetch(HF_API_BASE, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${hfApiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: HF_MODEL,
      messages: messages,
      max_tokens: 2048,
      temperature: 0.7,
      stream: false
    })
  });

  if (!res.ok) {
    let errMsg = `Status ${res.status}`;
    try {
      const errJson = await res.json();
      errMsg = errJson.error?.message || errJson.error || errMsg;
    } catch(e) {}
    throw new Error(errMsg);
  }

  const data = await res.json();
  return data.choices[0].message.content;
}

async function generateImage() {
  const promptInput = document.getElementById('img-prompt');
  const prompt = promptInput.value.trim();
  const steps = document.getElementById('img-steps').value;
  const seed = document.getElementById('img-seed').value;

  if (!prompt) {
    showNotification('Please enter a prompt', 'error');
    return;
  }
  if (!hfApiKey) {
    showNotification('Please save your HF API Token first', 'error');
    return;
  }

  setImgLoading(true);

  const body = {
    inputs: prompt,
    parameters: {
      num_inference_steps: parseInt(steps)
    }
  };

  if (seed) {
    body.parameters.seed = parseInt(seed);
  }

  try {
    const res = await fetch(FLUX_API_URL, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${hfApiKey}`,
        'Content-Type': 'application/json',
        'Accept': 'image/png'
      },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      let errMsg = `Status ${res.status}`;
      try {
        const errJson = await res.json();
        errMsg = errJson.error || errMsg;
      } catch(e) {}
      throw new Error(errMsg);
    }

    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);

    const outContainer = document.getElementById('img-output');
    outContainer.className = 'img-output-result';
    outContainer.innerHTML = `<img src="${objectUrl}" class="generated-image" alt="Generated image">`;

    const downloadBtn = document.getElementById('img-download');
    downloadBtn.href = objectUrl;
    downloadBtn.download = `flux-${Date.now()}.png`;

    document.getElementById('img-actions').classList.remove('hidden');
    showNotification('Image generated! 🎨', 'success');

  } catch (error) {
    const outContainer = document.getElementById('img-output');
    outContainer.className = 'img-output-placeholder';
    outContainer.innerHTML = `<div style="color:#ef4444; max-width:80%; text-align:center;">⚠️ Error: ${error.message}</div>`;
    showNotification(`Error: ${error.message}`, 'error');
  } finally {
    setImgLoading(false);
  }
}

function setImgLoading(isLoading) {
  const btn = document.getElementById('img-generate-btn');
  const outContainer = document.getElementById('img-output');
  const actions = document.getElementById('img-actions');

  if (isLoading) {
    btn.disabled = true;
    btn.innerHTML = `<div class="btn-spinner"></div> Generating...`;
    
    outContainer.className = 'img-output-placeholder';
    outContainer.innerHTML = `
      <div class="flux-loader">
        <div class="flux-bar"></div>
        <div class="flux-bar"></div>
        <div class="flux-bar"></div>
        <div class="flux-bar"></div>
      </div>
      <p style="margin-top:1rem;font-size:0.9rem;color:var(--text-secondary);">Generating with FLUX.1-schnell...</p>
    `;
    actions.classList.add('hidden');
  } else {
    btn.disabled = false;
    btn.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg> Generate Image`;
  }
}

// Fixed-position toast notification
function showNotification(message, type = 'success') {
  // Overwrite existing toast if there
  const existing = document.querySelector('.toast');
  if (existing) {
    existing.remove();
  }

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  document.body.appendChild(toast);

  // Trigger animation
  setTimeout(() => {
    toast.classList.add('show');
  }, 10);

  // Auto remove
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => {
      toast.remove();
    }, 300); // match CSS transition duration
  }, 3000);
}
