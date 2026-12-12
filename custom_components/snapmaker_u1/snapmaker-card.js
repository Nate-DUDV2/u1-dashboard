import { LitElement, html, css } from "https://unpkg.com/lit-element@2.4.0/lit-element.js?module";

// ==========================================
// UNIVERSAL EDITOR
// ==========================================
class SnapmakerUniversalEditor extends LitElement {
  static get properties() { return { hass: {}, _config: {} }; }
  setConfig(config) { this._config = config; }

  render() {
    if (!this.hass || !this._config) return html``;
    
    const entities = Object.keys(this.hass.states).filter(eid => eid.startsWith('sensor.') && eid.includes('snapmaker_u1') && eid.includes('_printer_state'));
    const cameras = Object.keys(this.hass.states).filter(eid => eid.startsWith('camera.') && eid.includes('snapmaker_u1'));
    
    return html`
      <div class="card-config">
        <h3>Snapmaker U1 Card Setup</h3>
        <p style="font-size: 12px; color: var(--secondary-text-color);">Select your printer's state sensor.</p>
        <select @change=${this._valueChanged} style="width: 100%; padding: 8px; background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 4px; margin-bottom: 12px;">
          <option value="">Select Printer Entity...</option>
          ${entities.map(ent => html`<option value=${ent} ?selected=${this._config.entity === ent}>${ent}</option>`)}
        </select>

        <p style="font-size: 12px; color: var(--secondary-text-color); margin-top: 12px;">Custom Printer Name (Optional)</p>
        <input type="text" placeholder="e.g. Gantry Gourmet" .value=${this._config.name || ''} @input=${this._nameChanged} style="width: 100%; padding: 8px; background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 4px; box-sizing: border-box;">

        <p style="font-size: 12px; color: var(--secondary-text-color); margin-top: 16px;">Case Camera Entity</p>
        <select @change=${this._caseCamChanged} style="width: 100%; padding: 8px; background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 4px; box-sizing: border-box;">
          <option value="">Select Case Camera...</option>
          ${cameras.map(ent => html`<option value=${ent} ?selected=${this._config.case_cam === ent}>${ent}</option>`)}
        </select>

        <div style="margin-top: 16px; display: flex; align-items: center; gap: 8px; padding: 10px; background: rgba(0,0,0,0.2); border-radius: 6px; border: 1px solid var(--divider-color);">
          <input type="checkbox" id="has_usb" .checked=${this._config.has_usb === true} @change=${this._usbToggleChanged} style="margin: 0; cursor: pointer; width: 16px; height: 16px;">
          <label for="has_usb" style="font-size: 14px; color: var(--primary-text-color); cursor: pointer; font-weight: bold;">Enable USB Camera Toggle</label>
        </div>

        ${this._config.has_usb === true ? html`
          <p style="font-size: 12px; color: var(--secondary-text-color); margin-top: 12px;">USB Camera Entity</p>
          <select @change=${this._usbCamChanged} style="width: 100%; padding: 8px; background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 4px; box-sizing: border-box;">
            <option value="">Select USB Camera...</option>
            ${cameras.map(ent => html`<option value=${ent} ?selected=${this._config.usb_cam === ent}>${ent}</option>`)}
          </select>
        ` : ''}
      </div>
    `;
  }

  _valueChanged(ev) {
    if (!this._config || !this.hass) return;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: { ...this._config, entity: ev.target.value } }, bubbles: true, composed: true }));
  }

  _nameChanged(ev) {
    if (!this._config || !this.hass) return;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: { ...this._config, name: ev.target.value } }, bubbles: true, composed: true }));
  }

  _caseCamChanged(ev) {
    if (!this._config || !this.hass) return;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: { ...this._config, case_cam: ev.target.value } }, bubbles: true, composed: true }));
  }

  _usbToggleChanged(ev) {
    if (!this._config || !this.hass) return;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: { ...this._config, has_usb: ev.target.checked } }, bubbles: true, composed: true }));
  }

  _usbCamChanged(ev) {
    if (!this._config || !this.hass) return;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: { ...this._config, usb_cam: ev.target.value } }, bubbles: true, composed: true }));
  }
}

if (!customElements.get("snapmaker-universal-editor")) {
  customElements.define("snapmaker-universal-editor", SnapmakerUniversalEditor);
}

// ==========================================
// SHARED HELPER LOGIC
// ==========================================
class SnapmakerBaseCard extends LitElement {
  static get properties() { return { hass: {}, config: {}, _liveData: { type: Object } }; }
  
  constructor() { 
    super(); 
    this._liveData = {}; 
    this._liveInterval = null;
  }

  static getConfigElement() { return document.createElement("snapmaker-universal-editor"); }
  setConfig(config) { this.config = config; }

  connectedCallback() {
    super.connectedCallback();
    this._liveInterval = setInterval(() => this._fetchLiveData(), 2000);
    this._fetchLiveData();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this._liveInterval) clearInterval(this._liveInterval);
  }

  async _fetchLiveData() {
    if (!this.hass || !this.config || !this.config.entity) return;
    const ip = this._getIpFromEntity();
    if (!ip || ip === "127.0.0.1") return;
    try {
      const data = await this.hass.callApi('GET', 'snapmaker_u1/query?ip=' + ip);
      if (data && data.result && data.result.status) {
        this._liveData = data.result.status;
        this._liveFailures = 0;
        this._extendedFirmware = data.extended_firmware;
        if (this._extendedFirmware === false && this._activeTab === 'fwconfig') this._activeTab = 'move';
        return;
      }
    } catch(e) {}
    // Printer off or restarting: after a few tries stop showing its last values
    this._liveFailures = (this._liveFailures || 0) + 1;
    if (this._liveFailures >= 3) this._liveData = {};
  }

  _getPrinterName() {
    if (this.config && this.config.name) return this.config.name;
    if (!this.hass || !this.config || !this.config.entity) return "Snapmaker U1";
    const stateObj = this.hass.states[this.config.entity];
    if (stateObj && stateObj.attributes && stateObj.attributes.friendly_name) {
      let name = stateObj.attributes.friendly_name.replace(/( Printer State|_printer_state)$/i, '').trim();
      name = name.replace(/\s*\(\d{1,3}(\.\d{1,3}){3}\)\s*/, '');
      return name;
    }
    return "Snapmaker U1";
  }

  _getIpSafe() {
    if (!this.config || !this.config.entity) return null;
    const match = this.config.entity.match(/_(\d{1,3}_\d{1,3}_\d{1,3}_\d{1,3})_/);
    return match ? match[1] : null;
  }

  _getIpFromEntity() {
    const ipSafe = this._getIpSafe();
    return ipSafe ? ipSafe.replace(/_/g, ".") : "127.0.0.1";
  }

  _getDerivedEntity(suffix) {
    if (!this.hass) return null;
    const ipSafe = this._getIpSafe();
    if (!ipSafe) return null;
    const targetSuffix = suffix.toLowerCase();
    const entityId = Object.keys(this.hass.states).find(id => id.includes('_' + ipSafe + '_') && id.endsWith('_' + targetSuffix));
    return entityId ? this.hass.states[entityId] : null;
  }

  _getState(suffix) { const e = this._getDerivedEntity(suffix); return e && e.state !== 'unknown' && e.state !== 'unavailable' ? e.state : "—"; }
  _getAttr(suffix, attr) { const e = this._getDerivedEntity(suffix); return e && e.attributes ? e.attributes[attr] : null; }
  
  _formatSize(bytes) { return (bytes / (1024 * 1024)).toFixed(2) + " MB"; }

  _showToast(title, msg, isError = false) {
    let toast = this.shadowRoot.getElementById('sm-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'sm-toast';
      toast.style.cssText = "position: absolute; top: 16px; right: 16px; background: #161B22; border: 1px solid #214A29; border-left: 4px solid #6BCB77; padding: 12px 16px; border-radius: 6px; color: white; box-shadow: 0 4px 12px rgba(0,0,0,0.5); opacity: 0; transition: opacity 0.3s; z-index: 9999; pointer-events: none; display: flex; align-items: center; gap: 10px; max-width: 80%;";
      toast.innerHTML = '<div id="sm-toast-dot" style="width:10px; height:10px; border-radius:50%; background:#6BCB77; flex-shrink:0;"></div><div><div id="sm-toast-title" style="font-weight:bold; font-size:14px; margin-bottom:2px;"></div><div id="sm-toast-msg" style="font-size:12px; color:#aaa;"></div></div>';
      this.shadowRoot.appendChild(toast);
    }
    this.shadowRoot.getElementById('sm-toast-title').innerText = title;
    this.shadowRoot.getElementById('sm-toast-msg').innerText = msg;
    const dot = this.shadowRoot.getElementById('sm-toast-dot');
    const color = isError ? '#FF6B6B' : '#6BCB77';
    dot.style.background = color; toast.style.borderLeftColor = color; toast.style.borderColor = isError ? '#4A1D1D' : '#214A29';
    toast.style.opacity = '1';
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => { toast.style.opacity = '0'; }, 4000);
  }

  async _sendGcode(gcode) {
    if (!this.hass) return;
    const ipSafe = this._getIpSafe();
    const termId = Object.keys(this.hass.states).find(id => id.startsWith('text.') && id.includes('_' + ipSafe + '_'));
    
    let payload = gcode;
    let isMacro = gcode.includes('\n');
    if (isMacro) {
      const commands = gcode.split('\n').map(c => c.trim()).filter(c => c.length > 0);
      payload = JSON.stringify({ commands: commands });
    }

    if (termId) {
      this._showToast("Command Sent", isMacro ? "Multi-line macro triggered" : gcode);
      try {
        await this.hass.callService('text', 'set_value', { entity_id: termId, value: payload });
      } catch (e) { this._showToast("Command Failed", e.message || "The printer refused it.", true); }
    } else {
      const ip = this._getIpFromEntity();
      try {
        await fetch('http://' + ip + ':7125/printer/gcode/script?script=' + encodeURIComponent(gcode), { method: "POST" });
        this._showToast("Command Sent", isMacro ? "Macro Sent" : gcode);
      } catch(e) { this._showToast("Send Failed", "Terminal Entity Missing.", true); }
    }
  }
}

// ==========================================
// 1. STATUS CARD
// ==========================================
class SnapmakerStatusCard extends SnapmakerBaseCard {
  static get properties() { 
    return { 
      ...super.properties, 
      _showCamera: { type: Boolean }, 
      _thumbnailUrl: { type: String }, 
      _cameraType: { type: String }, 
      _camLoading: { type: Boolean }
    }; 
  }

  constructor() { 
    super(); 
    this._showCamera = true; 
    this._thumbnailUrl = null; 
    this._lastFetchedFile = null; 
    this._cameraType = 'case'; 
    this._camLoading = true;
  }

  static get styles() {
    return css`
      ha-card { padding: 16px; display: flex; flex-direction: column; gap: 16px; position: relative; }
      .header { display: flex; justify-content: space-between; align-items: center; }
      .title { font-size: 18px; font-weight: 500; color: var(--primary-text-color); }
      .main-content { display: flex; gap: 16px; min-height: 200px; }
      .camera-feed { flex: 1; background: var(--secondary-background-color); border-radius: 8px; overflow: hidden; display: flex; justify-content: center; align-items: center; cursor: pointer; position: relative; border: 1px solid var(--divider-color); min-height: 180px; }
      .camera-feed img, .camera-feed iframe { width: 100%; height: 100%; border: none; object-fit: contain; }
      .stats-panel { width: 100px; display: flex; flex-direction: column; gap: 12px; background: var(--secondary-background-color); padding: 12px; border-radius: 8px; border: 1px solid var(--divider-color); }
      .stat-item { display: flex; flex-direction: column; }
      .stat-label { font-size: 11px; color: var(--secondary-text-color); display: flex; align-items: center; gap: 4px; }
      .stat-value { font-size: 16px; font-weight: 500; color: var(--primary-text-color); }
      .progress-container { display: flex; flex-direction: column; gap: 4px; }
      .progress-label { font-size: 12px; color: var(--secondary-text-color); display: flex; justify-content: space-between; }
      .progress-bar-bg { height: 6px; background: var(--secondary-background-color); border-radius: 4px; overflow: hidden; border: 1px solid var(--divider-color); }
      .progress-bar-fill { height: 100%; background: var(--primary-color); transition: width 0.3s ease; }
      .actions-row { display: flex; gap: 10px; margin-top: 8px; }
      .btn { flex: 1; padding: 12px; font-size: 14px; font-weight: bold; border-radius: 6px; cursor: pointer; border: none; text-align: center; transition: 0.2s; }
      .btn:disabled { opacity: 0.4; cursor: not-allowed; }
      .interactive-stat:hover { opacity: 0.7; cursor: pointer; }
      .loader { border: 3px solid var(--divider-color); border-top: 3px solid var(--primary-color); border-radius: 50%; width: 24px; height: 24px; animation: spin 1s linear infinite; margin-bottom: 8px; }
      @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
    `;
  }

  async updated(changedProperties) {
    super.updated(changedProperties);
    const isPreview = !this.config || !this.config.entity || !this.hass;
    if (isPreview) return;

    if (this.config.has_usb !== true && this._cameraType !== 'case') {
      this._cameraType = 'case';
    }

    let activeFile = this._liveData?.print_stats?.filename;
    if (!activeFile) activeFile = this._getState('filename');
    if (activeFile === '—') activeFile = this._getState('current_file');

    if (activeFile && activeFile !== '—' && activeFile !== this._lastFetchedFile) {
      this._lastFetchedFile = activeFile;
      let url = null;
      try {
        const res = await this.hass.fetchWithAuth('/api/snapmaker_u1/thumbnail?ip=' + this._getIpFromEntity() + '&filename=' + encodeURIComponent(activeFile));
        if (res.ok) url = URL.createObjectURL(await res.blob());
      } catch (e) {}
      if (activeFile !== this._lastFetchedFile) { if (url) URL.revokeObjectURL(url); return; }
      if (this._thumbnailUrl) URL.revokeObjectURL(this._thumbnailUrl);
      this._thumbnailUrl = url;
    }
  }

  render() {
    const isPreview = !this.config || !this.config.entity || !this.hass;

    const printerName = isPreview ? "Snapmaker U1 (Preview)" : this._getPrinterName();
    const liveState = isPreview ? "printing" : (this._liveData?.print_stats?.state || this._getState('printer_state'));
    const isPaused = liveState.toLowerCase() === 'paused';
    const isPrinting = liveState.toLowerCase() === 'printing';

    const info = this._liveData?.print_stats?.info || {};
    const layer = isPreview ? '42' : (info.current_layer != null ? info.current_layer : (this._getState('current_layer') === '—' ? '0' : this._getState('current_layer')));
    const tLayers = isPreview ? '150' : (info.total_layer != null ? info.total_layer : (this._getState('total_layers') === '—' ? '0' : this._getState('total_layers')));
    
    const bedTempRaw = this._liveData?.heater_bed?.temperature;
    const bedTemp = isPreview ? '60.0' : (bedTempRaw !== undefined ? bedTempRaw.toFixed(1) : (this._getState('bed_temp') === '—' ? '0.0' : this._getState('bed_temp')));
    
    const progRaw = this._liveData?.display_status?.progress;
    const prog = isPreview ? '28.0' : (progRaw !== undefined ? (progRaw * 100).toFixed(1) : (this._getState('print_progress') === '—' ? '0' : this._getState('print_progress')));
    
    const fanRaw = this._liveData?.fan?.speed;
    const fan = isPreview ? '100' : (fanRaw !== undefined ? (fanRaw * 100).toFixed(0) : (this._getState('fan_speed') === '—' ? '0' : this._getState('fan_speed')));
    
    const speedRaw = this._liveData?.gcode_move?.speed_factor;
    const speed = isPreview ? '100' : (speedRaw !== undefined ? (speedRaw * 100).toFixed(0) : (this._getState('print_speed') === '—' ? '0' : this._getState('print_speed')));

    let rawFile = this._liveData?.print_stats?.filename;
    if (!rawFile) {
      const fEnt = this._getDerivedEntity('filename');
      rawFile = (fEnt && fEnt.state !== 'unknown') ? fEnt.state : this._getState('current_file');
    }
    let currentFileStr = isPreview ? 'Awesome_Vase_Print.gcode' : 'Idle';
    if (!isPreview && rawFile && rawFile !== '—' && rawFile !== 'unknown') {
      currentFileStr = String(rawFile).split('/').pop();
    }

    let timeLeftStr = "";
    if ((isPrinting || isPaused) && progRaw > 0 && progRaw < 1) {
      const dur = this._liveData?.print_stats?.print_duration || 0;
      if (dur > 0) {
        const leftSecs = (dur / progRaw) - dur;
        const h = Math.floor(leftSecs / 3600);
        const m = Math.floor((leftSecs % 3600) / 60);
        timeLeftStr = " - " + (h > 0 ? h + "h " : "") + m + "m left";
      }
    }

    const printerIp = isPreview ? "127.0.0.1" : this._getIpFromEntity();
    let camCaseUrl = "";
    
    if (!isPreview) {
      const ipSafe = this._getIpSafe();
      let nameSlug = this.config?.name?.toLowerCase().replace(/[^a-z0-9]/g, '_') || "";
      const allCams = Object.keys(this.hass.states).filter(id => id.startsWith('camera.'));
      
      // This printer's own camera first, so a second printer's camera is never picked by mistake
      const caseCams = allCams.filter(id => id.includes('case'));
      let activeCaseCam = this.config.case_cam || caseCams.find(id => id.includes('_' + ipSafe + '_'))
        || caseCams.find(id => nameSlug && id.includes(nameSlug)) || (caseCams.length === 1 ? caseCams[0] : undefined);

      if (activeCaseCam && this.hass.states[activeCaseCam]?.attributes?.entity_picture) {
        camCaseUrl = this.hass.states[activeCaseCam].attributes.entity_picture.replace('/api/camera_proxy/', '/api/camera_proxy_stream/');
      }
    }

    const usbWebRtcUrl = 'http://' + printerIp + '/webcam2/webrtc';

    return html`
      <ha-card>
        <div class="header">
          <div class="title">${printerName}</div>
          <div style="color: var(--secondary-text-color); font-size: 14px; text-transform: capitalize;">${liveState}</div>
        </div>

        <div class="main-content">
          <div class="camera-feed" @click=${() => this._showCamera = !this._showCamera}>
            ${isPreview
              ? html`<div style="width:100%; height:100%; display:flex; flex-direction:column; justify-content:center; align-items:center; color:#555;"><ha-icon icon="mdi:printer-3d" style="--mdc-icon-size: 48px; margin-bottom: 8px;"></ha-icon><div>Live View</div></div>`
              : html`
                  <div style="position: relative; width: 100%; height: 100%; display: ${this._showCamera ? 'flex' : 'none'}; justify-content: center; align-items: center;">
                    ${this._cameraType === 'case' 
                      ? html`
                          ${this._camLoading ? html`<div style="position:absolute; inset:0; display:flex; flex-direction:column; justify-content:center; align-items:center; color:var(--secondary-text-color); font-size:12px; z-index:1;"><div class="loader"></div>Connecting Stream...</div>` : ''}
                          <img src="${camCaseUrl}" 
                               @load=${() => this._camLoading = false} 
                               @error=${() => this._camLoading = false} 
                               style="width: 100%; height: 100%; object-fit: contain; position: relative; z-index: 2; opacity: ${this._camLoading ? '0' : '1'}; transition: opacity 0.3s ease;" />
                        `
                      : html`
                          <iframe src="${usbWebRtcUrl}" 
                                  scrolling="no"
                                  style="width: 100%; height: 100%; border: none; overflow: hidden;"
                                  @load=${() => this._camLoading = false}>
                          </iframe>
                        `
                    }
                  </div>
                  
                  <div style="width: 100%; height: 100%; display: ${!this._showCamera ? 'flex' : 'none'}; flex-direction: column; justify-content: center; align-items: center;">
                    ${this._thumbnailUrl 
                      ? html`<img src="${this._thumbnailUrl}" style="width: 100%; height: 100%; object-fit: contain;" />` 
                      : html`<p style="color: #555; margin: 0;">No Thumbnail Available</p>`
                    }
                  </div>
                `
            }
          </div>
          <div class="stats-panel">
            <div class="stat-item interactive-stat" @click=${() => { if(!isPreview) { const t = prompt("Set Bed Temperature (°C):", "60"); if (t) this._sendGcode('M140 S' + t); }}}>
              <span class="stat-label">Bed</span>
              <span class="stat-value">${bedTemp}°C</span>
            </div>
            <div class="stat-item"><span class="stat-label">Layer</span><span class="stat-value">${layer}/${tLayers}</span></div>
            <div class="stat-item"><span class="stat-label">Speed</span><span class="stat-value">${speed}%</span></div>
            <div class="stat-item"><span class="stat-label">Fan</span><span class="stat-value">${fan}%</span></div>
            
            ${this.config?.has_usb === true ? html`
              <!-- USB / CASE CAMERA TOGGLE -->
              <div style="margin-top: 16px; display: flex; flex-direction: column; gap: 8px;">
                <span class="stat-label" style="font-weight: bold; letter-spacing: 1px;">CAMERA</span>
                <label style="font-size: 11px; color: ${this._cameraType === 'case' ? 'var(--primary-color)' : 'var(--secondary-text-color)'}; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                  <input type="radio" name="haCamType" .checked=${this._cameraType === 'case'} @change=${() => { this._cameraType = 'case'; this._camLoading = true; }} style="margin:0; cursor: pointer;"> CASE
                </label>
                <label style="font-size: 11px; color: ${this._cameraType === 'usb' ? 'var(--primary-color)' : 'var(--secondary-text-color)'}; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                  <input type="radio" name="haCamType" .checked=${this._cameraType === 'usb'} @change=${() => { this._cameraType = 'usb'; this._camLoading = true; }} style="margin:0; cursor: pointer;"> USB
                </label>
              </div>
            ` : ''}
          </div>
        </div>

        <div class="progress-container">
          <div class="progress-label">
            <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
              ${currentFileStr} <span style="opacity: 0.7;">${timeLeftStr}</span>
            </span>
            <span>${prog}%</span>
          </div>
          <div class="progress-bar-bg"><div class="progress-bar-fill" style="width: ${prog}%;"></div></div>
        </div>

        <div class="actions-row">
          <button class="btn" style="background:var(--secondary-background-color); color:var(--primary-text-color);" 
            ?disabled=${isPreview || (!isPaused && !isPrinting)}
            @click=${() => { this.hass.callService('button', 'press', {entity_id: this._getDerivedEntity(isPaused ? 'resume_print' : 'pause_print').entity_id}); this._showToast("Command Sent", isPaused ? "Resuming Print" : "Pausing Print"); }}>
            ${isPaused ? '▶ Resume' : 'II Pause'}
          </button>
          <button class="btn" style="background:#3a2325; color:#ff4f4f;" 
            ?disabled=${isPreview || (!isPaused && !isPrinting)}
            @click=${() => { if(confirm("Stop Print?")) { this.hass.callService('button', 'press', {entity_id: this._getDerivedEntity('stop_print').entity_id}); this._showToast("Command Sent", "Stopping Print", true); } }}>
            ⏹ Stop
          </button>
        </div>
      </ha-card>
    `;
  }
}

if (!customElements.get("snapmaker-status-card")) {
  customElements.define("snapmaker-status-card", SnapmakerStatusCard);
}


// ==========================================
// 2. AMS / SPOOL CARD
// ==========================================
class SnapmakerSpoolCard extends SnapmakerBaseCard {
  static get properties() { return { ...super.properties, _selectedTool: { type: Number }, _customMaterials: { type: Array } }; }
  
  constructor() { 
    super(); 
    this._selectedTool = null;
    this._baseMaterials = ["PLA", "PLA Silk", "PETG", "TPU", "ABS", "ASA", "PC", "Nylon", "PVA", "HIPS"];
    const storedMats = localStorage.getItem('snapmaker_custom_mats');
    this._customMaterials = storedMats ? JSON.parse(storedMats) : [];
  }

  static get styles() {
    return css`
      ha-card { padding: 16px; position: relative; }
      .title { font-size: 16px; font-weight: 500; color: var(--primary-text-color); margin-bottom: 16px; }
      .spool-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
      .spool-slot { background: var(--secondary-background-color); border-radius: 8px; padding: 12px; display: flex; flex-direction: column; align-items: center; text-align: center; cursor: pointer; transition: 0.2s; border: 1px solid var(--divider-color); }
      .spool-slot:hover { background: rgba(255,255,255,0.05); }
      .spool-index { font-size: 11px; color: var(--secondary-text-color); margin-bottom: 8px; font-weight: bold; }
      .spool-color { width: 32px; height: 32px; border-radius: 50%; box-shadow: inset 0 2px 4px rgba(0,0,0,0.3); margin-bottom: 8px; }
      .spool-type { font-size: 14px; font-weight: bold; color: var(--primary-text-color); text-transform: uppercase; }
      .spool-temp { font-size: 12px; color: var(--secondary-text-color); margin-top: 4px; padding: 4px 8px; border-radius: 4px; }
      
      .modal-overlay { position: absolute; top:0; left:0; right:0; bottom:0; background: rgba(0,0,0,0.8); border-radius: var(--ha-card-border-radius, 12px); display: flex; justify-content: center; align-items: center; z-index: 10; }
      .modal-content { background: var(--card-background-color); padding: 20px; border-radius: 8px; width: 85%; border: 1px solid var(--divider-color); max-height: 90vh; overflow-y: auto; }
      .modal-title { font-size: 16px; color: var(--primary-text-color); margin-bottom: 16px; font-weight: bold; border-bottom: 1px solid var(--divider-color); padding-bottom: 8px; }
      .section-label { font-size: 12px; color: var(--secondary-text-color); margin-bottom: 6px; margin-top: 12px; }
      .row { display: flex; gap: 8px; align-items: center; }
      .input-box { flex: 1; padding: 10px; background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 4px; outline: none; }
      .btn { padding: 10px 16px; border-radius: 6px; border: none; cursor: pointer; font-weight: bold; transition: 0.2s; }
      .btn:hover { opacity: 0.8; }
      .btn-cancel { background: var(--secondary-background-color); color: var(--primary-text-color); }
      .btn-save { background: var(--primary-color); color: var(--text-primary-color); }
      .btn-action { background: #2c313c; color: white; }
    `;
  }

  _runAttachMacro(ext) { this._sendGcode(ext === 0 ? "pick_extruder" : 'pick_extruder' + ext); }
  _runDetachMacro(ext) { this._sendGcode(ext === 0 ? "park_extruder" : 'park_extruder' + ext); }
  _runLoadMacro(ext) {
    const pickMacro = ext === 0 ? "pick_extruder" : 'pick_extruder' + ext;
    const toolName = ext === 0 ? "extruder" : 'extruder' + ext;
    this._sendGcode(pickMacro + '\nACTIVATE_EXTRUDER EXTRUDER=' + toolName + '\nAUTO_FEEDING EXTRUDER=' + ext + ' LOAD=1');
  }
  _runUnloadMacro(ext) {
    const pickMacro = ext === 0 ? "pick_extruder" : 'pick_extruder' + ext;
    const toolName = ext === 0 ? "extruder" : 'extruder' + ext;
    this._sendGcode(pickMacro + '\nACTIVATE_EXTRUDER EXTRUDER=' + toolName + '\nAUTO_FEEDING EXTRUDER=' + ext + ' UNLOAD=1 STAGE=prepare\nAUTO_FEEDING EXTRUDER=' + ext + ' UNLOAD=1 STAGE=doing');
  }

  _handleAddCustomMaterial() {
    const newMat = prompt("Enter new custom material name (e.g., PLA-CF):");
    if (newMat && newMat.trim() !== "") {
      const cleanMat = newMat.trim().toUpperCase();
      if (!this._baseMaterials.includes(cleanMat) && !this._customMaterials.includes(cleanMat)) {
        this._customMaterials = [...this._customMaterials, cleanMat];
        localStorage.setItem('snapmaker_custom_mats', JSON.stringify(this._customMaterials));
      }
      setTimeout(() => {
        const selectBox = this.shadowRoot.getElementById('spool_mat_select');
        if (selectBox) selectBox.value = cleanMat;
      }, 50);
    } else {
      const selectBox = this.shadowRoot.getElementById('spool_mat_select');
      if (selectBox) selectBox.value = this._getState('tool_' + (this._selectedTool + 1) + '_spool');
    }
  }

  async _saveSpool() {
    const tool = this._selectedTool;
    const matInput = this.shadowRoot.getElementById('spool_mat_select').value;
    const col = this.shadowRoot.getElementById('spool_col_input').value;
    this._selectedTool = null;
    try {
      await this.hass.callService("snapmaker_u1", "edit_spool", {
        ip_address: this._getIpFromEntity(), tool: tool, material: matInput, color: col
      });
      this._showToast("Spool Saved", "Saved settings for Tool " + (tool + 1));
    } catch (e) { this._showToast("Spool Not Saved", e.message || "The printer refused it.", true); }
  }

  render() {
    const isPreview = !this.config || !this.config.entity || !this.hass;
    const mockMats = ["PLA", "PETG", "TPU", "ABS"];
    const mockCols = ["#e91e63", "#00bcd4", "#ff9800", "#444444"];

    const allMaterials = [...this._baseMaterials, ...this._customMaterials];
    const currentMat = (this._selectedTool !== null && !isPreview) ? this._getState('tool_' + (this._selectedTool + 1) + '_spool') : "PLA";
    const extKeys = ['extruder', 'extruder1', 'extruder2', 'extruder3'];

    return html`
      <ha-card>
        <div class="title">Toolheads</div>
        <div class="spool-grid">
          ${[1, 2, 3, 4].map(i => {
            const mat = isPreview ? mockMats[i-1] : this._getState('tool_' + i + '_spool');
            const col = isPreview ? mockCols[i-1] : (this._getAttr('tool_' + i + '_spool', 'hex_color') || '#2c313c');
            
            let temp = "0.0";
            if (isPreview) {
               temp = i === 1 ? "200.0" : "0.0";
            } else {
               let tempRaw = this._liveData?.[extKeys[i-1]]?.temperature;
               temp = tempRaw !== undefined ? tempRaw.toFixed(1) : (this._getState('tool_' + i + '_temp') === '—' ? '0.0' : this._getState('tool_' + i + '_temp'));
            }

            return html`
              <div class="spool-slot" @click=${() => { if(!isPreview) this._selectedTool = i-1; }}>
                <div class="spool-index">${i}</div>
                <div class="spool-color" style="background-color: ${mat === '—' || mat === 'NONE' ? '#2c313c' : col};"></div>
                <div class="spool-type">${mat === '—' ? 'NONE' : mat}</div>
                <div class="spool-temp">${temp}°C</div>
              </div>
            `;
          })}
        </div>

        ${this._selectedTool !== null && !isPreview ? html`
          <div class="modal-overlay">
            <div class="modal-content">
              <div class="modal-title">Settings: Tool ${this._selectedTool + 1}</div>
              
              <div class="row" style="margin-bottom: 16px;">
                <div style="flex:1;">
                  <div class="section-label" style="margin-top:0;">Set Temp (°C)</div>
                  <div class="row">
                    <input type="number" id="tool_temp_input" value="200" class="input-box">
                    <button class="btn btn-save" @click=${() => {
                      const t = this.shadowRoot.getElementById('tool_temp_input').value;
                      this._sendGcode('M104 T' + this._selectedTool + ' A0 S' + t);
                    }}>Heat</button>
                  </div>
                </div>
                <div style="flex:1;">
                  <div class="section-label" style="margin-top:0;">Toolhead</div>
                  <div class="row">
                    <button class="btn btn-action" style="flex:1;" @click=${() => this._runAttachMacro(this._selectedTool)}>Attach</button>
                    <button class="btn btn-action" style="flex:1;" @click=${() => this._runDetachMacro(this._selectedTool)}>Detach</button>
                  </div>
                </div>
              </div>

              <div class="section-label">Filament Actions</div>
              <div class="row" style="margin-bottom: 16px;">
                <button class="btn" style="flex:1; background:#1d3b25; color:#6bfc8b;" @click=${() => this._runLoadMacro(this._selectedTool)}>⬇ Load</button>
                <button class="btn" style="flex:1; background:#3a2325; color:#ff6b6b;" @click=${() => this._runUnloadMacro(this._selectedTool)}>⬆ Unload</button>
              </div>

              <hr style="border-color:var(--divider-color); opacity:0.3; margin:16px 0;">

              <div class="section-label">Material</div>
              <select id="spool_mat_select" class="input-box" style="width:100%;" @change=${(e) => { if(e.target.value === '__CUSTOM__') this._handleAddCustomMaterial(); }}>
                ${allMaterials.map(m => html`<option value="${m}" ?selected=${m === currentMat}>${m}</option>`)}
                ${!allMaterials.includes(currentMat) && currentMat !== '—' ? html`<option value="${currentMat}" selected>${currentMat}</option>` : ''}
                <option value="__CUSTOM__">➕ Add Custom Material...</option>
              </select>

              <div class="section-label">Color</div>
              <input type="color" id="spool_col_input" value="${this._getAttr('tool_' + (this._selectedTool + 1) + '_spool', 'hex_color') || '#ffffff'}" style="width:100%; height:40px; background:none; border:none; cursor:pointer;">

              <div class="row" style="justify-content: space-between; margin-top: 24px;">
                <button class="btn btn-cancel" @click=${() => this._selectedTool = null}>Cancel</button>
                <button class="btn btn-save" @click=${this._saveSpool}>Save Spool</button>
              </div>
            </div>
          </div>
        ` : ''}
      </ha-card>
    `;
  }
}

if (!customElements.get("snapmaker-spool-card")) {
  customElements.define("snapmaker-spool-card", SnapmakerSpoolCard);
}

// ==========================================
// 3. CONTROL PANEL CARD
// ==========================================
class SnapmakerControlCard extends SnapmakerBaseCard {
  static get properties() {
    return {
      ...super.properties,
      _activeTab: { type: String },
      _jogStep: { type: Number },
      _extrudeTool: { type: Number },
      _terminalHistory: { type: Array },
      _iframeLoading: { type: Boolean }
    };
  }

  constructor() {
    super();
    this._activeTab = 'move';
    this._jogStep = 10;
    this._extrudeTool = 0;
    this._terminalHistory = [];
    this._termInterval = null;
    this._iframeLoading = true;
  }

  connectedCallback() {
    super.connectedCallback();
    this._termInterval = setInterval(() => this._fetchTerminal(), 2500);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this._termInterval) clearInterval(this._termInterval);
  }

  async _fetchTerminal() {
    if (this._activeTab !== 'terminal' || !this.hass || !this.config || !this.config.entity) return;
    const ip = this._getIpFromEntity();
    try {
      const data = await this.hass.callApi('GET', 'snapmaker_u1/terminal?ip=' + ip);
      if (data && data.result && data.result.gcode_store) {
        const logs = data.result.gcode_store.map(item => item.message).filter(msg => msg !== 'ok');
        this._terminalHistory = logs.slice(-75); 
      } else {
        this._terminalHistory = ["Error: Unable to parse logs.", JSON.stringify(data)];
      }
    } catch(e) {
      this._terminalHistory = ["❌ FAILED TO FETCH LOGS", "Attempting IP: " + ip, "Error: " + (e.message || e.error || "no answer")];
    }
    this.requestUpdate();
    setTimeout(() => {
      const termDiv = this.shadowRoot.getElementById('terminal-box');
      if (termDiv) termDiv.scrollTop = termDiv.scrollHeight;
    }, 50);
  }

  _colorizeTerminal(msg) {
    if (!msg) return html``;
    if (msg.startsWith('//')) return html`<div style="color: #00FFFF; margin-bottom:2px;">${msg}</div>`; 
    if (msg.startsWith('!!') || msg.includes('Error') || msg.includes('FAILED')) return html`<div style="color: #FF4F4F; margin-bottom:2px;">${msg}</div>`; 
    return html`<div style="color: #FFFFFF; margin-bottom:2px;">${msg}</div>`; 
  }

  static get styles() {
    return css`
      ha-card { padding: 16px; position: relative; }
      .tabs { display: flex; gap: 8px; margin-bottom: 16px; border-bottom: 1px solid var(--divider-color); padding-bottom: 8px; flex-wrap: wrap; }
      .tab { background: none; border: none; color: var(--secondary-text-color); font-size: 14px; font-weight: bold; cursor: pointer; padding: 6px 12px; border-radius: 4px; transition: 0.2s; }
      .tab.active { background: var(--secondary-background-color); color: var(--primary-text-color); }
      .tab:hover:not(.active) { color: var(--primary-text-color); }

      .grid-container { display: flex; gap: 16px; justify-content: center; align-items: center; flex-wrap: wrap; }
      .dpad { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
      .zpad { display: flex; flex-direction: column; gap: 8px; }
      
      .btn { background: var(--secondary-background-color); color: var(--primary-text-color); border: none; border-radius: 6px; padding: 12px; font-size: 14px; font-weight: bold; cursor: pointer; transition: 0.2s; }
      .btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .btn:hover:not(:disabled) { filter: brightness(1.2); }
      .btn-primary { background: var(--primary-color); color: var(--text-primary-color); }

      .step-row { display: flex; gap: 8px; justify-content: center; margin-bottom: 16px; }
      .step-btn { flex: 1; padding: 8px; background: var(--secondary-background-color); border: none; border-radius: 4px; color: var(--primary-text-color); cursor: pointer; font-weight: bold; }
      .step-btn.active { background: var(--primary-color); color: var(--text-primary-color); }

      .terminal-row { display: flex; gap: 8px; margin-top: 16px; border-top: 1px solid var(--divider-color); padding-top: 16px; }
      input { flex: 1; padding: 10px; border-radius: 6px; border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); outline: none; }
      
      .term-box { background: #0f1115; color: #fff; font-family: monospace; height: 220px; overflow-y: auto; padding: 12px; border-radius: 6px; font-size: 12px; white-space: pre-wrap; word-break: break-all; border: 1px solid var(--divider-color); }
      
      .loader { border: 3px solid var(--divider-color); border-top: 3px solid var(--primary-color); border-radius: 50%; width: 24px; height: 24px; animation: spin 1s linear infinite; margin-bottom: 8px; }
      @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
    `;
  }

  _jog(axis, direction) {
    const dist = direction * this._jogStep;
    const feedrate = (axis === 'Z') ? 600 : 6000;
    this._sendGcode('SAVE_GCODE_STATE NAME=_ui_movement\nG91\nG1 ' + axis + dist + ' F' + feedrate + '\nRESTORE_GCODE_STATE NAME=_ui_movement');
  }

  _extrude(distance) {
    this._sendGcode('T' + this._extrudeTool + ' A0\nSAVE_GCODE_STATE NAME=_ui_extrude\nM83\nG1 E' + distance + ' F300\nRESTORE_GCODE_STATE NAME=_ui_extrude');
  }

  _submitTerminal() {
    const i = this.shadowRoot.getElementById('gcode');
    if (i && i.value) {
      this._sendGcode(i.value);
      this._terminalHistory = [...this._terminalHistory, "> " + i.value];
      i.value = '';
      setTimeout(() => {
        const termDiv = this.shadowRoot.getElementById('terminal-box');
        if (termDiv) termDiv.scrollTop = termDiv.scrollHeight;
      }, 50);
    }
  }

  render() {
    const isPreview = !this.config || !this.config.entity || !this.hass;

    return html`
      <ha-card>
        <div class="tabs">
          <button class="tab ${this._activeTab === 'move' ? 'active' : ''}" @click=${() => this._activeTab = 'move'}>Move</button>
          <button class="tab ${this._activeTab === 'extrude' ? 'active' : ''}" @click=${() => this._activeTab = 'extrude'}>Extrude</button>
          <button class="tab ${this._activeTab === 'fluidd' ? 'active' : ''}" @click=${() => { this._activeTab = 'fluidd'; this._iframeLoading = true; }}>Fluidd</button>
          <button class="tab ${this._activeTab === 'terminal' ? 'active' : ''}" @click=${() => { this._activeTab = 'terminal'; if(!isPreview) this._fetchTerminal(); }}>Terminal</button>
          ${this._extendedFirmware === false ? '' : html`<button class="tab ${this._activeTab === 'fwconfig' ? 'active' : ''}" @click=${() => { this._activeTab = 'fwconfig'; this._iframeLoading = true; }}>FW Config</button>`}
        </div>

        ${this._activeTab === 'move' ? html`
          <div class="step-row">
            <button class="step-btn ${this._jogStep === 0.1 ? 'active' : ''}" @click=${() => this._jogStep = 0.1}>0.1</button>
            <button class="step-btn ${this._jogStep === 1 ? 'active' : ''}" @click=${() => this._jogStep = 1}>1</button>
            <button class="step-btn ${this._jogStep === 10 ? 'active' : ''}" @click=${() => this._jogStep = 10}>10</button>
            <button class="step-btn ${this._jogStep === 50 ? 'active' : ''}" @click=${() => this._jogStep = 50}>50</button>
          </div>
          <div class="grid-container">
            <div class="dpad">
              <div></div><button class="btn" ?disabled=${isPreview} @click=${() => this._jog('Y', 1)}>Y+</button><div></div>
              <button class="btn" ?disabled=${isPreview} @click=${() => this._jog('X', -1)}>X-</button>
              <button class="btn" ?disabled=${isPreview} @click=${() => this._sendGcode('G28')} title="Home All"><ha-icon icon="mdi:home"></ha-icon></button>
              <button class="btn" ?disabled=${isPreview} @click=${() => this._jog('X', 1)}>X+</button>
              <div></div><button class="btn" ?disabled=${isPreview} @click=${() => this._jog('Y', -1)}>Y-</button><div></div>
            </div>
            <div class="zpad">
              <button class="btn" ?disabled=${isPreview} @click=${() => this._jog('Z', 1)}>Z+</button>
              <button class="btn" ?disabled=${isPreview} @click=${() => this._sendGcode('G28 Z')} title="Home Z"><ha-icon icon="mdi:home"></ha-icon> Z</button>
              <button class="btn" ?disabled=${isPreview} @click=${() => this._jog('Z', -1)}>Z-</button>
            </div>
          </div>
        ` : ''}

        ${this._activeTab === 'extrude' ? html`
          <div style="font-size: 12px; color: var(--secondary-text-color); margin-bottom: 8px;">Select Target Extruder:</div>
          <div class="step-row">
            <button class="step-btn ${this._extrudeTool === 0 ? 'active' : ''}" @click=${() => this._extrudeTool = 0}>1</button>
            <button class="step-btn ${this._extrudeTool === 1 ? 'active' : ''}" @click=${() => this._extrudeTool = 1}>2</button>
            <button class="step-btn ${this._extrudeTool === 2 ? 'active' : ''}" @click=${() => this._extrudeTool = 2}>3</button>
            <button class="step-btn ${this._extrudeTool === 3 ? 'active' : ''}" @click=${() => this._extrudeTool = 3}>4</button>
          </div>
          <div style="display: flex; gap: 16px; margin-top: 16px;">
            <button class="btn" style="flex:1; background:#1d3b25; color:#6bfc8b;" ?disabled=${isPreview} @click=${() => this._extrude(20)}>⬇ Extrude</button>
            <button class="btn" style="flex:1; background:#3a2325; color:#ff6b6b;" ?disabled=${isPreview} @click=${() => this._extrude(-20)}>⬆ Retract</button>
          </div>
        ` : ''}

        ${this._activeTab === 'fluidd' ? html`
          <div style="height: 450px; width: 100%; border-radius: 6px; overflow: hidden; border: 1px solid var(--divider-color); background: var(--secondary-background-color); position: relative;">
            ${isPreview 
              ? html`<div style="display:flex; height:100%; justify-content:center; align-items:center; color:var(--secondary-text-color);">[Fluidd Interface Preview]</div>`
              : html`
                  ${this._iframeLoading ? html`<div style="position:absolute; inset:0; display:flex; flex-direction:column; justify-content:center; align-items:center; color:var(--secondary-text-color); font-size:12px; z-index:1;"><div class="loader"></div>Loading Interface...</div>` : ''}
                  <iframe src="http://${this._getIpFromEntity()}/" @load=${() => this._iframeLoading = false} style="width: 100%; height: 100%; border: none; position: relative; z-index: 2; opacity: ${this._iframeLoading ? '0' : '1'}; transition: opacity 0.3s ease;"></iframe>
                `
            }
          </div>
        ` : ''}

        ${this._activeTab === 'terminal' ? html`
          <div id="terminal-box" class="term-box">
            ${isPreview ? html`<div style="color:#00FFFF;">// Connected to Snapmaker API Proxy</div><div style="color:#00FFFF;">// Waiting for terminal stream...</div>` : ''}
            ${this._terminalHistory.map(line => this._colorizeTerminal(line))}
            ${this._terminalHistory.length === 0 && !isPreview ? html`<div style="color:#555;">Waiting for logs...</div>` : ''}
          </div>
          
          <div class="terminal-row">
            <input type="text" id="gcode" placeholder="Send command..." ?disabled=${isPreview} @keydown=${e => { if(e.key === 'Enter') this._submitTerminal(); }}>
            <button class="btn btn-primary" ?disabled=${isPreview} @click=${this._submitTerminal}>Send</button>
          </div>
        ` : ''}

        ${this._activeTab === 'fwconfig' ? html`
          <div style="height: 280px; width: 100%; border-radius: 6px; overflow: hidden; border: 1px solid var(--divider-color); background: var(--secondary-background-color); position: relative;">
            ${isPreview 
              ? html`<div style="display:flex; height:100%; justify-content:center; align-items:center; color:var(--secondary-text-color);">[Firmware Config Preview]</div>`
              : html`
                  ${this._iframeLoading ? html`<div style="position:absolute; inset:0; display:flex; flex-direction:column; justify-content:center; align-items:center; color:var(--secondary-text-color); font-size:12px; z-index:1;"><div class="loader"></div>Loading Settings...</div>` : ''}
                  <iframe src="http://${this._getIpFromEntity()}/firmware-config/" @load=${() => this._iframeLoading = false} style="width: 100%; height: 100%; border: none; position: relative; z-index: 2; opacity: ${this._iframeLoading ? '0' : '1'}; transition: opacity 0.3s ease;"></iframe>
                `
            }
          </div>
        ` : ''}
      </ha-card>
    `;
  }
}

if (!customElements.get("snapmaker-control-card")) {
  customElements.define("snapmaker-control-card", SnapmakerControlCard);
}

// ==========================================
// 4. STORAGE & LAUNCH CARD
// ==========================================
class SnapmakerStorageCard extends SnapmakerBaseCard {
  static get properties() { 
    return { 
      ...super.properties, 
      _showModal: { type: Boolean },
      _modalMode: { type: String },
      _selectedFilename: { type: String },
      _pendingFileObj: { type: Object },
      _bedLeveling: { type: Boolean }, _timelapse: { type: Boolean }, _multiColor: { type: Boolean },
      _t0: { type: Number }, _t1: { type: Number }, _t2: { type: Number }, _t3: { type: Number }
    }; 
  }
  
  constructor() { 
    super(); 
    this._showModal = false;
    this._selectedFilename = null;
    this._bedLeveling = true; this._timelapse = false; this._multiColor = false;
    this._t0 = 0; this._t1 = 1; this._t2 = 2; this._t3 = 3;
  }

  static get styles() {
    return css`
      ha-card { padding: 16px; position: relative; }
      .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
      .title { font-size: 16px; font-weight: 500; color: var(--primary-text-color); margin-bottom: 12px; }
      .refresh-btn { background: none; border: none; color: var(--primary-color); cursor: pointer; display: flex; align-items: center; gap: 4px; }
      .upload-btn { width: 100%; padding: 12px; background: #1f2b23; border: 1px solid #2d4734; color: #84e296; font-size: 14px; font-weight: bold; border-radius: 6px; cursor: pointer; margin-bottom: 12px; transition: 0.2s; }
      .upload-btn:disabled { opacity: 0.4; cursor: not-allowed; }
      
      .file-list { max-height: 250px; overflow-y: auto; background: var(--secondary-background-color); border-radius: 6px; }
      .file-item { display: flex; justify-content: space-between; padding: 10px 12px; border-bottom: 1px solid var(--divider-color); cursor: pointer; transition: 0.1s; }
      .file-item:hover { background: rgba(255,255,255,0.05); }
      .file-item.selected { background: var(--primary-color); }
      .file-item.selected .file-name, .file-item.selected .file-size { color: var(--text-primary-color); }
      
      .file-name { font-size: 13px; color: var(--primary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 70%; }
      .file-size { font-size: 12px; color: var(--secondary-text-color); }
      
      .modal-overlay { position: absolute; top:0; left:0; right:0; bottom:0; background: rgba(0,0,0,0.8); border-radius: var(--ha-card-border-radius, 12px); display: flex; justify-content: center; align-items: center; z-index: 10; }
      .modal-content { background: var(--card-background-color); padding: 20px; border-radius: 8px; width: 85%; border: 1px solid var(--divider-color); }
      .modal-title { font-size: 14px; color: var(--primary-text-color); margin-bottom: 16px; word-break: break-all; font-weight: bold; }
      .modal-actions { display: flex; justify-content: space-between; margin-top: 20px; }
      .btn { padding: 8px 16px; border-radius: 6px; border: none; cursor: pointer; font-weight: bold; transition: 0.2s;}
      .btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .btn-cancel { background: var(--secondary-background-color); color: var(--primary-text-color); }
      .btn-launch { background: var(--primary-color); color: var(--text-primary-color); }
      
      .grid-2x2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 16px; }
      .map-select { width: 100%; padding: 8px; background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 4px; outline: none; font-size: 12px; }
    `;
  }

  _triggerFileUpload() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.gcode';
    input.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      this._pendingFileObj = file;
      this._selectedFilename = file.name;
      this._modalMode = 'upload';
      this._showModal = true;
    };
    input.click();
  }

  _selectFile(filename) {
    this._selectedFilename = filename;
  }

  _deleteFile() {
    if (!this._selectedFilename) return;
    if (confirm("Permanently delete " + this._selectedFilename + "?")) {
      const filename = this._selectedFilename;
      this._selectedFilename = null;
      this.hass.callService("snapmaker_u1", "delete_file", { ip_address: this._getIpFromEntity(), filename: filename })
        .then(() => this._showToast("File Deleted", filename + " removed."))
        .catch(e => this._showToast("Not Deleted", e.message || "The printer refused it.", true));
    }
  }

  _closeModal() {
    // Back to the file list, otherwise Delete and Launch stay off after an upload
    if (this._modalMode === 'upload') { this._selectedFilename = null; this._pendingFileObj = null; }
    this._modalMode = null;
    this._showModal = false;
  }

  async _launchJob() {
    const file = this._modalMode === 'upload' ? this._pendingFileObj : null;
    let filename = this._selectedFilename;
    const job = {
      ip_address: this._getIpFromEntity(),
      bed_leveling: this._bedLeveling, timelapse: this._timelapse, multicolor: this._multiColor,
      t0_map: this._t0, t1_map: this._t1, t2_map: this._t2, t3_map: this._t3
    };
    this._closeModal();
    this._selectedFilename = null;

    if (file) {
      this._showToast("Uploading...", "Sending " + file.name + " to printer...");
      const formData = new FormData();
      formData.append("ip", job.ip_address);
      formData.append("file", file);
      try {
        const response = await this.hass.fetchWithAuth("/api/snapmaker_u1/upload", { method: "POST", body: formData });
        const result = await response.json();
        if (!result || !result.item) {
          this._showToast("Upload Failed", result?.error?.message || result?.error || "Printer rejected the file.", true);
          return;
        }
        filename = result.item.path;
      } catch (error) {
        this._showToast("Upload Error", error.message, true);
        return;
      }
    }

    this._showToast(file ? "Upload Complete" : "Starting Print", "Launching " + filename + "...");
    try {
      await this.hass.callService("snapmaker_u1", "start_print_job", { ...job, filename: filename });
    } catch (e) { this._showToast("Print Not Started", e.message || "The printer refused it.", true); }
  }

  render() {
    const isPreview = !this.config || !this.config.entity || !this.hass;

    const fileList = isPreview ? [
      {path: "OrcaCube_PLA_31m55s.gcode", size: 3565158},
      {path: "Benchy_DualColor.gcode", size: 8452104},
      {path: "Gantry_Bracket.gcode", size: 12045000}
    ] : (this._getAttr('gcode_file_list', 'file_list') || []);
    
    const mat1 = this._getState('tool_1_spool'); const mat2 = this._getState('tool_2_spool');
    const mat3 = this._getState('tool_3_spool'); const mat4 = this._getState('tool_4_spool');

    return html`
      <ha-card>
        <div class="header">
          <div class="title">Internal Storage</div>
          <div style="display:flex; gap:8px;">
            <button class="btn" style="background:#3a2325; color:#ff4f4f; padding:6px 12px; font-size:12px;" @click=${this._deleteFile} ?disabled=${!this._selectedFilename || this._modalMode === 'upload' || isPreview}>Delete</button>
            <button class="btn" style="padding:6px 12px; font-size:12px;" @click=${() => this.hass.callService('homeassistant', 'update_entity', { entity_id: this._getDerivedEntity('gcode_file_list').entity_id })} ?disabled=${isPreview}><ha-icon icon="mdi:refresh" style="--mdc-icon-size: 14px;"></ha-icon></button>
            <button class="btn" style="background:#1d3b25; color:#6bfc8b; padding:6px 12px; font-size:12px;" @click=${() => { this._modalMode = 'internal'; this._showModal = true; }} ?disabled=${!this._selectedFilename || this._modalMode === 'upload' || isPreview}>▶ Launch</button>
          </div>
        </div>

        <button class="upload-btn" @click=${this._triggerFileUpload} ?disabled=${isPreview}>📤 Upload & Print from PC</button>

        <div class="file-list">
          ${fileList.length === 0 ? html`<div style="padding: 12px; text-align: center; color: var(--secondary-text-color);">No files found.</div>` : ''}
          ${fileList.map(f => html`
            <div class="file-item ${this._selectedFilename === f.path ? 'selected' : ''}" @click=${() => this._selectFile(f.path)}>
              <div class="file-name" title="${f.path}">${f.path}</div>
              <div class="file-size">${(f.size / 1024 / 1024).toFixed(1)} MB</div>
            </div>
          `)}
        </div>

        ${this._showModal && !isPreview ? html`
          <div class="modal-overlay">
            <div class="modal-content">
              <div class="modal-title">Print Options: <br><span style="font-weight:normal; font-size:12px;">${this._selectedFilename}</span></div>
              
              <div style="display:flex; flex-direction:column; gap:12px; margin-bottom:16px;">
                <label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-size:14px; color:var(--primary-text-color);">
                  <input type="checkbox" .checked=${this._bedLeveling} @change=${e => this._bedLeveling = e.target.checked}> Auto Bed Leveling
                </label>
                <label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-size:14px; color:var(--primary-text-color);">
                  <input type="checkbox" .checked=${this._timelapse} @change=${e => this._timelapse = e.target.checked}> Record Timelapse
                </label>
                <label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-size:14px; color:var(--primary-text-color);">
                  <input type="checkbox" .checked=${this._multiColor} @change=${e => this._multiColor = e.target.checked}> Multicolor Print
                </label>
              </div>

              <div style="font-size:12px; color:var(--secondary-text-color); margin-bottom:8px;">Toolhead Mapping:</div>
              <div class="grid-2x2">
                <div>
                  <div style="font-size:11px; margin-bottom:2px;">Map T0 (Main) To:</div>
                  <select class="map-select" @change=${e => this._t0 = Number(e.target.value)}>
                    <option value="0" ?selected=${this._t0 === 0}>Tool 1 (${mat1})</option>
                    <option value="1" ?selected=${this._t0 === 1}>Tool 2 (${mat2})</option>
                    <option value="2" ?selected=${this._t0 === 2}>Tool 3 (${mat3})</option>
                    <option value="3" ?selected=${this._t0 === 3}>Tool 4 (${mat4})</option>
                  </select>
                </div>
                ${this._multiColor ? html`
                  <div>
                    <div style="font-size:11px; margin-bottom:2px;">Map T1 To:</div>
                    <select class="map-select" @change=${e => this._t1 = Number(e.target.value)}>
                      <option value="0" ?selected=${this._t1 === 0}>Tool 1 (${mat1})</option>
                      <option value="1" ?selected=${this._t1 === 1}>Tool 2 (${mat2})</option>
                      <option value="2" ?selected=${this._t1 === 2}>Tool 3 (${mat3})</option>
                      <option value="3" ?selected=${this._t1 === 3}>Tool 4 (${mat4})</option>
                    </select>
                  </div>
                  <div>
                    <div style="font-size:11px; margin-bottom:2px;">Map T2 To:</div>
                    <select class="map-select" @change=${e => this._t2 = Number(e.target.value)}>
                      <option value="0" ?selected=${this._t2 === 0}>Tool 1 (${mat1})</option>
                      <option value="1" ?selected=${this._t2 === 1}>Tool 2 (${mat2})</option>
                      <option value="2" ?selected=${this._t2 === 2}>Tool 3 (${mat3})</option>
                      <option value="3" ?selected=${this._t2 === 3}>Tool 4 (${mat4})</option>
                    </select>
                  </div>
                  <div>
                    <div style="font-size:11px; margin-bottom:2px;">Map T3 To:</div>
                    <select class="map-select" @change=${e => this._t3 = Number(e.target.value)}>
                      <option value="0" ?selected=${this._t3 === 0}>Tool 1 (${mat1})</option>
                      <option value="1" ?selected=${this._t3 === 1}>Tool 2 (${mat2})</option>
                      <option value="2" ?selected=${this._t3 === 2}>Tool 3 (${mat3})</option>
                      <option value="3" ?selected=${this._t3 === 3}>Tool 4 (${mat4})</option>
                    </select>
                  </div>
                ` : ''}
              </div>

              <div class="modal-actions">
                <button class="btn btn-cancel" @click=${this._closeModal}>Cancel</button>
                <button class="btn btn-launch" @click=${this._launchJob}>Launch Print</button>
              </div>
            </div>
          </div>
        ` : ''}
      </ha-card>
    `;
  }
}

if (!customElements.get("snapmaker-storage-card")) {
  customElements.define("snapmaker-storage-card", SnapmakerStorageCard);
}


// ==========================================
// 5. BAMBU -> U1 3MF CONVERTER CARD
// ==========================================
class SnapmakerConverterCard extends SnapmakerBaseCard {
  static get properties() {
    return {
      ...super.properties,
      _converterFile: { type: Object },
      _converterLog: { type: String },
      _bambuFileColors: { type: Array },
      _bambuFileTypes: { type: Array },
      _targetFilaments: { type: Array },
      _isConverting: { type: Boolean }
    };
  }

  constructor() {
    super();
    this._converterFile = null;
    this._converterLog = '';
    this._bambuFileColors = [];
    this._bambuFileTypes = [];
    this._targetFilaments = [];
    this._isConverting = false;
  }

  async connectedCallback() {
    super.connectedCallback();
    if (typeof window.JSZip === 'undefined') {
      const script = document.createElement('script');
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
      document.head.appendChild(script);
    }
  }

  static get styles() {
    return css`
      ha-card { padding: 16px; position: relative; font-family: var(--paper-font-body1_-_font-family, sans-serif); }
      .title-section { text-align: center; margin-bottom: 24px; padding-top: 8px; }
      .title-conv { font-size: 20px; font-weight: 500; color: var(--primary-text-color); display: flex; align-items: center; justify-content: center; gap: 10px; }
      .subtitle-conv { font-size: 12px; color: var(--secondary-text-color); margin-top: 4px; }
      .upload-area { border-bottom: 1px solid var(--divider-color); padding-bottom: 20px; margin-bottom: 20px; text-align: center; }
      .mapping-row { display: flex; align-items: center; justify-content: space-between; background: rgba(0,0,0,0.1); padding: 12px; border-radius: 8px; margin-bottom: 8px; border: 1px solid var(--divider-color); }
      .color-box { width: 30px; height: 30px; border-radius: 50%; border: 1px solid #111; box-shadow: inset 0 2px 4px rgba(0,0,0,0.5); }
      .log { color: var(--secondary-text-color); font-size: 13px; margin-top: 12px; text-align: center; font-weight: bold; }
      .log.error { color: #ff4f4f; }
      .log.success { color: #6bfc8b; }
      .btn-conv { background: var(--secondary-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 6px; padding: 12px; font-size: 14px; font-weight: bold; cursor: pointer; transition: 0.2s; width: 100%; text-align: center; }
      .btn-conv-primary { background: #00a8cc; color: white; border: none; }
      .btn-conv:hover:not([disabled]) { filter: brightness(1.2); }
      .btn-conv[disabled] { opacity: 0.5; cursor: not-allowed; }
      .loader-small { display: inline-block; width: 14px; height: 14px; border: 2px solid #fff; border-bottom-color: transparent; border-radius: 50%; animation: spin 1s linear infinite; margin-right: 8px; vertical-align: middle; }
    `;
  }

  async _handleBambuFileSelect(e) {
    if (typeof window.JSZip === 'undefined') {
      this._converterLog = "JSZip library loading, please try again in 1 second.";
      this.requestUpdate();
      return;
    }
    
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      this._converterFile = file;
      this._converterLog = "Reading Original Bambu Colors...";
      this.requestUpdate();

      try {
        const zip = new window.JSZip();
        const loadedZip = await zip.loadAsync(file);
        const projFile = loadedZip.file("Metadata/project_settings.config");

        if (projFile) {
          const text = await projFile.async("text");
          const parsed = JSON.parse(text);

          const rawColors = parsed.filament_colour || [];
          const rawTypes = parsed.filament_type || [];
          const rawNames = parsed.filament_settings_id || [];

          if (rawColors.length > 0) {
            const hexColors = rawColors.map(c => typeof c === 'string' ? c.substring(0,7) : '#1A1A1A');
            const types = rawColors.map((_, i) => rawTypes[i] || 'PLA');
            
            const importedFilaments = hexColors.map((c, i) => {
              let cleanName = typeof rawNames[i] === 'string' ? rawNames[i].split('@')[0].trim() : `${types[i]} Custom`;
              cleanName = cleanName.replace(/^\*\s*/, '');
              return { color: c, type: types[i] || 'PLA', name: cleanName };
            });

            this._bambuFileColors = hexColors;
            this._bambuFileTypes = types;
            this._targetFilaments = importedFilaments;
          } else {
            this._bambuFileColors = ['#1A1A1A', '#FF0000', '#FFFFFF', '#FFFF00'];
            this._bambuFileTypes = ['PLA', 'PLA', 'PLA', 'PLA'];
            this._targetFilaments = [{ color: '#1A1A1A', type: 'PLA', name: 'Filament 1' }, { color: '#FF0000', type: 'PLA', name: 'Filament 2' }, { color: '#FFFFFF', type: 'PLA', name: 'Filament 3' }, { color: '#FFFF00', type: 'PLA', name: 'Filament 4' }];
          }
        }
        this._converterLog = projFile ? "" : "❌ This 3MF has no slicer settings in it, so it can't be converted.";
      } catch (err) {
        this._converterLog = "Loaded file successfully (fallback).";
        this._bambuFileColors = ['#1A1A1A', '#FF0000', '#FFFFFF', '#FFFF00'];
        this._bambuFileTypes = ['PLA', 'PLA', 'PLA', 'PLA'];
        this._targetFilaments = [{ color: '#1A1A1A', type: 'PLA', name: 'Filament 1' }, { color: '#FF0000', type: 'PLA', name: 'Filament 2' }, { color: '#FFFFFF', type: 'PLA', name: 'Filament 3' }, { color: '#FFFF00', type: 'PLA', name: 'Filament 4' }];
      }
      this.requestUpdate();
    }
  }

  async _process3mfFile() {
    if (!this._converterFile) throw new Error("No file selected!");
    this._converterLog = 'Extracting MakerWorld .3mf file natively...';
    this.requestUpdate();

    const zip = new window.JSZip();
    const loadedZip = await zip.loadAsync(this._converterFile);

    this._converterLog = 'Transplanting hardware identity & mapping standard filament profiles...';
    this.requestUpdate();

    const u1ColorsHex7 = this._targetFilaments.map(f => {
      let c = f.color.startsWith('#') ? f.color : '#' + f.color;
      return c.substring(0, 7).toUpperCase();
    });
    const u1Types = this._targetFilaments.map(f => f.type || 'PLA');
    const u1PresetsWithStar = this._targetFilaments.map(f => `* Snapmaker ${f.name}`);
    const u1PresetsClean = this._targetFilaments.map(f => `Snapmaker ${f.name}`);

    const projFile = loadedZip.file("Metadata/project_settings.config");
    if (!projFile) throw new Error("Invalid 3MF: Missing project_settings.config");

    let proj = {};
    try {
      proj = JSON.parse(await projFile.async("text"));
    } catch (e) {
      throw new Error("Failed to parse project_settings.config");
    }

    // 1. DYNAMIC BED SIZE DETECTION
    let origBedW = 256;
    let origBedH = 256;

    if (proj["printable_area"]) {
      try {
        const areaArr = Array.isArray(proj["printable_area"]) ? proj["printable_area"] : [proj["printable_area"]];
        let maxX = 0, maxY = 0;
        areaArr.forEach(pt => {
          const matches = String(pt).match(/([\d\.]+)\s*x\s*([\d\.]+)/i);
          if (matches) {
            const px = parseFloat(matches[1]);
            const py = parseFloat(matches[2]);
            if (px > maxX) maxX = px;
            if (py > maxY) maxY = py;
          }
        });
        if (maxX > 50) origBedW = Math.round(maxX);
        if (maxY > 50) origBedH = Math.round(maxY);
      } catch (e) {}
    }
    
    // Fallback detection for A1 mini
    if (origBedW === 256 && proj["printer_model"] && proj["printer_model"].includes("A1 mini")) {
      origBedW = 180;
      origBedH = 180;
    }

    const newBedW = 270;
    const newBedH = 270;
    const origPitchX = origBedW + 10;
    const origPitchY = origBedH + 10;
    const newPitchX = newBedW + 10;
    const newPitchY = newBedH + 10;

    const shiftCoord = (x, y) => {
      if (isNaN(x) || isNaN(y)) return { newX: x, newY: y };
      const col = Math.round((x - (origBedW / 2)) / origPitchX);
      const row = Math.round((y - (origBedH / 2)) / origPitchY);
      
      const newCenterX = (newBedW / 2) + (col * newPitchX);
      const newCenterY = (newBedH / 2) + (row * newPitchY);
      
      const oldCenterX = (origBedW / 2) + (col * origPitchX);
      const oldCenterY = (origBedH / 2) + (row * origPitchY);
      
      const newX = x + (newCenterX - oldCenterX);
      const newY = y + (newCenterY - oldCenterY);
      return { newX, newY };
    };

    const arrayKeysToFlatten = [
      "initial_layer_speed", "initial_layer_infill_speed", "outer_wall_speed",
      "inner_wall_speed", "sparse_infill_speed", "top_surface_speed",
      "bridge_speed", "gap_infill_speed", "internal_solid_infill_speed",
      "support_speed", "support_interface_speed", "travel_speed", "travel_speed_z",
      "small_perimeter_speed", "small_perimeter_threshold", "overhang_1_4_speed", "overhang_2_4_speed", "overhang_3_4_speed", "overhang_4_4_speed",
      "overhang_totally_speed", "vertical_shell_speed", "initial_layer_acceleration", "outer_wall_acceleration", "inner_wall_acceleration",
      "default_acceleration", "travel_acceleration", "top_surface_acceleration", "sparse_infill_acceleration", "top_solid_infill_flow_ratio", "enable_overhang_speed"
    ];

    for (let i=0; i<arrayKeysToFlatten.length; i++) {
      const key = arrayKeysToFlatten[i];
      if (proj[key] && Array.isArray(proj[key]) && proj[key].length > 0) {
        proj[key] = proj[key][0];
      }
    }

    const u1PrinterName = "Snapmaker U1 (0.4 nozzle)";
    const baseProcessName = "0.20 Standard @Snapmaker U1 (0.4 nozzle)";

    proj["printer_model"] = "Snapmaker U1";
    proj["printer_settings_id"] = u1PrinterName;
    proj["printer_preset"] = u1PrinterName;
    proj["default_printer_preset"] = u1PrinterName;
    proj["print_settings_id"] = baseProcessName;
    proj["default_print_profile"] = baseProcessName;
    proj["process_preset"] = "* " + baseProcessName; 
    proj["base_process"] = baseProcessName;
    proj["print_compatible_printers"] = [u1PrinterName];
    proj["compatible_printers"] = [];
    proj["upward_compatible_machine"] = [];
    proj["default_filament_profile"] = u1PresetsClean;

    proj["printable_area"] = ["0x0", "270x0", "270x270", "0x270"];
    proj["printable_height"] = "270";
    proj["nozzle_diameter"] = ["0.4", "0.4", "0.4", "0.4"];
    proj["nozzle_type"] = "hardened_steel";
    proj["nozzle_volume"] = "143";
    proj["bed_exclude_area"] = ["0x0"];
    proj["gcode_flavor"] = "klipper";
    proj["use_relative_e_distances"] = "1";

    proj["wipe_tower_enable"] = "0"; 
    proj["prime_tower_enable"] = "0"; 
    proj["wipe_tower_no_sparse_layers"] = "0"; 
    proj["prime_volume"] = "45"; 
    proj["prime_tower_brim_width"] = "2"; 

    proj["machine_start_gcode"] = [
      ";===== date: 20260128 =====================", "", "PRINT_START", "DEFECT_DETECTION_START", "SET_PRINT_STATS_INFO TOTAL_LAYER={total_layer_count} CURRENT_LAYER=0",
      "TIMELAPSE_START", "M140 S{bed_temperature_initial_layer_single}", "M104 T{initial_extruder} S140", "M204 S10000", "{if chamber_cooling_mode==0}",
      "; 保温", "SET_PURIFIER_MODE MODE=3 DESIRE_TEMP=45 FAN_SPEED=0.6 DELAY_OFF=600", "{elsif chamber_cooling_mode==2}", "; 强冷",
      "SET_PURIFIER_MODE MODE=1 DESIRE_TEMP=42 ALARM_TEMP=45 FAN_SPEED=0.6 DELAY_OFF=0", "{else}", "; 弱冷", "SET_PURIFIER_MODE MODE=3 DESIRE_TEMP=0 FAN_SPEED=0.6 DELAY_OFF=600",
      "{endif}", "G28 X Y", "DEFECT_DETECT_NOODLE_FIRST", ";===== 床面异物检测 ========", "T{initial_extruder}", "G90", "DEFECT_DETECTION_DETECT_BED",
      ";===== 取放头检测 =================", "SM_PRINT_CHECK_SWITCH_EXTRUDER", "", ";===== 自动进料 & 挤出流量 & 预挤出 ======================",
      "SM_PRINT_EXTRUDER_PREHEAT EXTRUDER=1 TEMP=140", "SM_PRINT_AUTO_FEED EXTRUDER=0", "SM_PRINT_FLOW_CALIBRATE EXTRUDER=0", "SM_PRINT_EXTRUDER_PREHEAT EXTRUDER=2 TEMP=140",
      "SM_PRINT_AUTO_FEED EXTRUDER=1", "SM_PRINT_FLOW_CALIBRATE EXTRUDER=1", "SM_PRINT_EXTRUDER_PREHEAT EXTRUDER=3 TEMP=140", "SM_PRINT_AUTO_FEED EXTRUDER=2",
      "SM_PRINT_FLOW_CALIBRATE EXTRUDER=2", "SM_PRINT_AUTO_FEED EXTRUDER=3", "SM_PRINT_FLOW_CALIBRATE EXTRUDER=3", "M104 S0 T0 A0", "M104 S0 T1 A0", "M104 S0 T2 A0",
      "M104 S0 T3 A0", "M104 T{initial_extruder} S{nozzle_temperature[initial_extruder] - 90}", "", ";===== 粗回零 =================", "T{initial_extruder}",
      "M106 S255", "M106 P2 S0", "MOVE_TO_DISCARD_FILAMENT_POSITION", "M109 T{initial_extruder} S{nozzle_temperature[initial_extruder] - 90}",
      "ROUGHLY_CLEAN_NOZZLE_WITH_DISCARD", "MOVE_TO_XY_IDLE_POSITION_EXTRUDER", "G28 Z I140 J140", "", ";===== 检测钢板 =================", "DETECT_BED_PLATE", "",
      ";===== 深度清洁喷嘴 =================", "G90", "G0 Z5 F10000", "MOVE_TO_DISCARD_FILAMENT_POSITION", "M109 S{nozzle_temperature[initial_extruder] - 50}",
      "ROUGHLY_CLEAN_NOZZLE", "MOVE_TO_XY_IDLE_POSITION_EXTRUDER", "FINELY_CLEAN_NOZZLE_STAGE_1", "M104 S{nozzle_temperature[initial_extruder] - 90}",
      "G0 Z5 F10000", "MOVE_TO_DISCARD_FILAMENT_POSITION", "ROUGHLY_CLEAN_NOZZLE", "MOVE_TO_XY_IDLE_POSITION_EXTRUDER", "FINELY_CLEAN_NOZZLE_STAGE_2", "",
      ";===== 精回零 =================", "M106 S255", "M109 S{nozzle_temperature[initial_extruder] - 90}", "M190 S{bed_temperature_initial_layer_single}",
      "M107 P2", "G90", "G0 Z5 F10000", "WAIT_CHAMBER_TEMP TIMEOUT=180", "{if curr_bed_type==\"High Temp Plate\"}", "G28 Z Z_OFFSET -0.07",
      "{elsif curr_bed_type==\"Graphic Effect Plate\"}", "G28 Z Z_OFFSET -0.07", "{else}", "G28 Z", "{endif}", "", ";===== 热床调平 =================",
      "{if curr_bed_type==\"High Temp Plate\"}", "BED_MESH_CALIBRATE PROBE_COUNT=11,11 Z_OFFSET=-0.07", "{elsif curr_bed_type==\"Graphic Effect Plate\"}",
      "BED_MESH_CALIBRATE PROBE_COUNT=11,11 Z_OFFSET=-0.07", "{else}", "BED_MESH_CALIBRATE PROBE_COUNT=11,11", "{endif}", "", ";===== 画起始线 =================",
      "G90", "G1 Z1.5", "G0 X85 Y1 Z2 F18000", "M109 S{nozzle_temperature_initial_layer[initial_extruder]}", "G1 Z0.2", "M83", "G1 X185 E15 F360", "G1 Z1.5", "", "G90", "M106 S0"
    ].join("\n");

    proj["machine_end_gcode"] = ["{if print_sequence == \"by object\"}", "G91", "G1 X2 Y2 Z1 F24000", "G90", "G1 Z{max_layer_z+2} F600", "{endif}", "PRINT_END", "TIMELAPSE_STOP"].join("\n");
    proj["machine_pause_gcode"] = "M600";
    proj["before_layer_change_gcode"] = [";BEFORE_LAYER_CHANGE", ";[layer_z]", "G92 E0", "TIMELAPSE_TAKE_FRAME", "DEFECT_DETECTION_DETECT"].join("\n");
    proj["layer_change_gcode"] = [";AFTER_LAYER_CHANGE", ";[layer_z]", "SET_PRINT_STATS_INFO TOTAL_LAYER={total_layer_count} CURRENT_LAYER={layer_num+1}"].join("\n");
    
    proj["change_filament_gcode"] = [
      ";===== date: 20251213=====================", "; Change Tool[previous_extruder] -> Tool[next_extruder] (layer [layer_num])", "{",
      "local max_speed_toolchange = 350.0;", "local wait_for_extruder_temp = true;", "position[2] = position[2] + 2.0;",
      "local speed_toolchange = max_speed_toolchange;", "if travel_speed < max_speed_toolchange then", "      speed_toolchange = travel_speed;", "endif",
      "\"G91", "G1 Z1.5 F1800", "G90", "\";", "\"G1 F\" + (speed_toolchange * 60) + \"\\n\";",
      "if wait_for_extruder_temp and not((layer_num < 0) and (next_extruder == initial_tool)) then", "      \"\\n\";", "      \"; \" + layer_num + \"\\n\";",
      "      if layer_num == 0 then", "            \"M109 S\" + first_layer_temperature[next_extruder] + \" T\" + next_extruder + \"\\n\";", "      else",
      "            \"M109 S\" + temperature[next_extruder] + \" T\" + next_extruder + \"\\n\";", "      endif", "endif", "\"M400\" + \"\\n\";", "\"T\" + next_extruder + \"\\n\";",
      "if filament_type[next_extruder] == \"PVA\" then", "\"SET_VELOCITY_LIMIT ACCEL=3000\\n\";", "else", "endif",
      "if previous_extruder != next_extruder and initial_extruder != next_extruder then", "\"SM_PRINT_PREEXTRUDE_FILAMENT INDEX=\" + next_extruder + \"\\n\";", "endif",
      "\"G90\\n\";", "}"
    ].join("\n");

    const numFils = u1Types.length;
    const padAll = (arr, fallback) => {
      if (!Array.isArray(arr)) arr = [];
      const result = [];
      for (let i = 0; i < numFils; i++) {
        result.push(arr[i] !== undefined ? String(arr[i]) : fallback);
      }
      return result;
    };

    proj["filament_colour"] = u1ColorsHex7;
    proj["filament_multi_colors"] = u1ColorsHex7;
    proj["extruder_colour"] = u1ColorsHex7;
    proj["filament_type"] = u1Types;
    
    proj["filament_preset"] = u1PresetsClean;
    proj["filament_settings_id"] = u1PresetsClean;
    proj["filament_ids"] = u1PresetsClean;
    proj["filament_vendor"] = new Array(numFils).fill("Snapmaker");

    proj["filament_flow_ratio"] = padAll(proj["filament_flow_ratio"], "0.98");
    proj["filament_prime_volume"] = padAll(proj["filament_prime_volume"], "45");
    proj["filament_max_volumetric_speed"] = padAll(proj["filament_max_volumetric_speed"], "12");
    proj["nozzle_temperature"] = padAll(proj["nozzle_temperature"], "220");
    proj["nozzle_temperature_initial_layer"] = padAll(proj["nozzle_temperature_initial_layer"], "220");
    proj["hot_plate_temp"] = padAll(proj["hot_plate_temp"], "55");
    proj["hot_plate_temp_initial_layer"] = padAll(proj["hot_plate_temp_initial_layer"], "55");
    proj["textured_plate_temp"] = padAll(proj["textured_plate_temp"], "55");
    proj["textured_plate_temp_initial_layer"] = padAll(proj["textured_plate_temp_initial_layer"], "55");

    if (proj["raft_first_layer_expansion"] === "-1" || proj["raft_first_layer_expansion"] === -1) proj["raft_first_layer_expansion"] = "0";
    if (proj["tree_support_wall_count"] === "-1" || proj["tree_support_wall_count"] === -1) proj["tree_support_wall_count"] = "0";
    ['sparse_infill_filament', 'solid_infill_filament', 'wall_filament', 'support_filament', 'support_interface_filament', 'initial_layer_infill_filament'].forEach(k => {
      if (proj[k] === "0" || proj[k] === 0) proj[k] = "1";
    });
    if (["enabled", "1", "true", true].includes(proj["ensure_vertical_shell_thickness"])) {
      proj["ensure_vertical_shell_thickness"] = "ensure_all";
    }

    loadedZip.file("Metadata/project_settings.config", JSON.stringify(proj, null, 2));

    const sliceInfoXml = ["<?xml version=\"1.0\" encoding=\"UTF-8\"?>", "<config>", "  <header>", "    <header_item key=\"X-BBL-Client-Type\" value=\"slicer\"/>", "    <header_item key=\"X-BBL-Client-Version\" value=\"\"/>", "  </header>", "</config>"].join("\n");
    loadedZip.file("Metadata/slice_info.config", sliceInfoXml);

    this._converterLog = 'Re-centering multi-plate grid coordinates...';
    this.requestUpdate();

    // 1. UPDATE ORCA SLICER'S INTERNAL PLATE ASSIGNMENT JSON MATRICES
    const plateFiles = Object.keys(loadedZip.files).filter(name => name.match(/^Metadata\/plate_.*\.json$/));
    for (const pFile of plateFiles) {
      try {
        let plateData = JSON.parse(await loadedZip.file(pFile).async("text"));
        plateData.filament_colors = u1ColorsHex7;
        plateData.filament_ids = u1PresetsWithStar;
        
        if (plateData.models && Array.isArray(plateData.models)) {
            plateData.models.forEach(model => {
                if (model.instances && Array.isArray(model.instances)) {
                    model.instances.forEach(inst => {
                        if (inst.pos && inst.pos.length >= 2) {
                            let x = parseFloat(inst.pos[0]);
                            let y = parseFloat(inst.pos[1]);
                            let { newX, newY } = shiftCoord(x, y);
                            inst.pos[0] = newX;
                            inst.pos[1] = newY;
                        }
                    });
                }
            });
        }
        loadedZip.file(pFile, JSON.stringify(plateData));
      } catch (e) {}
    }

    // 2. UPDATE ORCA'S ASSEMBLY MATRICES
    const modelSettingsFile = loadedZip.file("Metadata/model_settings.config");
    if (modelSettingsFile) {
        try {
            let modelSettings = JSON.parse(await modelSettingsFile.async("text"));
            const shiftMatrix = (obj) => {
                if (!obj) return;
                if (typeof obj === 'object') {
                    for (let key in obj) {
                        if (key === 'assemble_matrix' && typeof obj[key] === 'string') {
                            let parts = obj[key].trim().split(/\s+/);
                            if (parts.length >= 14) {
                                let x = parseFloat(parts[12]);
                                let y = parseFloat(parts[13]);
                                let { newX, newY } = shiftCoord(x, y);
                                parts[12] = newX.toFixed(5);
                                parts[13] = newY.toFixed(5);
                                obj[key] = parts.join(' ');
                            }
                        } else {
                            shiftMatrix(obj[key]);
                        }
                    }
                }
            };
            shiftMatrix(modelSettings);
            loadedZip.file("Metadata/model_settings.config", JSON.stringify(modelSettings, null, 2));
        } catch (e) {}
    }

    // 3. UPDATE RAW 3D MESH COORDINATES (ROOT ITEMS ONLY)
    const modelFile = loadedZip.file("3D/3dmodel.model");
    if (modelFile) {
      let xmlText = await modelFile.async("text");
      
      // RESTORED: Exact regex from the working React app.
      xmlText = xmlText.replace(/<item\s+([^>]*?)transform="([^"]+)"([^>]*)>/g, (match, before, transformStr, after) => {
        const parts = transformStr.trim().split(/\s+/);
        if (parts.length >= 12) {
            let x = parseFloat(parts[9]);
            let y = parseFloat(parts[10]);
            let { newX, newY } = shiftCoord(x, y);
            
            parts[9] = newX.toFixed(5);
            parts[10] = newY.toFixed(5);
            
            // Format without backticks to keep VS Code happy
            return "<item " + before + "transform=\"" + parts.join(" ") + "\"" + after + ">";
        }
        return match;
      });

      loadedZip.file("3D/3dmodel.model", xmlText);
    }

    this._converterLog = 'Repackaging clean U1 .3mf file...';
    this.requestUpdate();
    return await loadedZip.generateAsync({ type: "blob", compression: "DEFLATE" });
  }

  async _handleSave3MFToPC() {
    this._isConverting = true;
    this.requestUpdate();
    
    try {
      const new3mfBlob = await this._process3mfFile();
      
      let baseName = this._converterFile.name.replace(/\.3mf$/i, '');
      baseName = baseName.replace(/[^a-zA-Z0-9.-]/g, '_'); 
      const targetFilename = baseName + '_U1.3mf';
      
      const url = URL.createObjectURL(new3mfBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = targetFilename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      
      this._converterLog = '✅ Saved successfully! Ready for Snapmaker Orca.';
      this._isConverting = false;
      this.requestUpdate();
      
      const doneFile = this._converterFile;
      setTimeout(() => {
        if (this._converterFile !== doneFile || this._isConverting) return; // another file was picked meanwhile
        this._converterFile = null;
        this._converterLog = ''; 
        this._bambuFileColors = []; 
        this._targetFilaments = []; 
        this.requestUpdate();
      }, 8000);
    } catch (err) {
      this._isConverting = false;
      this._converterLog = "❌ Error: " + err.message;
      this.requestUpdate();
    }
  }

  render() {
    return html`
      <ha-card>
        <div class="title-section">
          <div class="title-conv">
            <ha-icon icon="mdi:swap-horizontal" style="color: var(--primary-color);"></ha-icon>
            Bambu ➔ Snapmaker U1
          </div>
          <div class="subtitle-conv">Convert .3mf projects for Snapmaker Orca.</div>
        </div>

        <div class="upload-area">
          <input type="file" id="bambuFileInput" accept=".3mf" style="display: none;" @change=${this._handleBambuFileSelect} />
          <button class="btn-conv" @click=${() => this.shadowRoot.getElementById('bambuFileInput').click()}>
            ${this._converterFile ? "📂 Selected: " + this._converterFile.name : "📂 Select MakerWorld .3MF File"}
          </button>
        </div>

        ${this._converterFile && this._bambuFileColors.length > 0 ? html`
          <div style="display: flex; flex-direction: column; gap: 8px;">
            <div style="font-size: 12px; color: var(--secondary-text-color); margin-bottom: 4px;">U1 Filament Configuration</div>
            
            ${this._bambuFileColors.map((bColor, idx) => html`
              <div class="mapping-row">
                <div style="display: flex; align-items: center; gap: 12px; min-width: 120px;">
                  <div class="color-box" style="background-color: ${bColor};"></div>
                  <div style="display: flex; flex-direction: column;">
                    <input 
                      type="text" 
                      .value=${this._targetFilaments[idx]?.name || `Filament ${idx+1}`}
                      @input=${(e) => {
                        this._targetFilaments[idx].name = e.target.value;
                        this.requestUpdate();
                      }}
                      style="padding: 4px; background: transparent; color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 4px; font-size: 13px; font-weight: bold; outline: none; width: 100px;"
                    />
                    <span style="font-size: 11px; color: var(--secondary-text-color); margin-top:2px;">Original: ${this._bambuFileTypes[idx] || 'PLA'}</span>
                  </div>
                </div>
                
                <div style="color: var(--secondary-text-color); font-weight: bold; padding: 0 10px;">➔</div>
                
                <div style="display: flex; align-items: center; gap: 10px;">
                  <input type="color" 
                    .value=${this._targetFilaments[idx]?.color || '#FFFFFF'}
                    @input=${(e) => {
                      this._targetFilaments[idx].color = e.target.value;
                      this.requestUpdate();
                    }}
                    style="width: 32px; height: 32px; border: none; border-radius: 4px; cursor: pointer; padding: 0; background: transparent;"
                  />
                  <select 
                    @change=${(e) => {
                      this._targetFilaments[idx].type = e.target.value;
                      this.requestUpdate();
                    }}
                    style="padding: 6px; background: var(--card-background-color); color: var(--primary-text-color); border: 1px solid var(--divider-color); border-radius: 4px; font-size: 13px; outline: none;"
                  >
                    ${[...new Set(["PLA", "PETG", "ABS", "TPU", "ASA", "PA-CF", "PLA-CF", "PETG-CF", this._targetFilaments[idx]?.type || "PLA"])].map(t => html`
                      <option value=${t} ?selected=${t === (this._targetFilaments[idx]?.type || "PLA")}>${t}</option>`)}
                  </select>
                </div>
              </div>
            `)}
          </div>
        ` : ''}

        ${this._converterFile ? html`
          <div style="display: flex; gap: 10px; margin-top: 20px;">
            <button class="btn-conv btn-conv-primary" style="flex: 2;" ?disabled=${this._isConverting} @click=${this._handleSave3MFToPC}>
              ${this._isConverting ? html`<span class="loader-small"></span> Converting...` : '⚡ Convert and Download'}
            </button>
            <button class="btn-conv" style="flex: 1;" ?disabled=${this._isConverting} @click=${() => { this._converterFile = null; this._converterLog = ''; this._bambuFileColors = []; this._targetFilaments = []; this.requestUpdate(); }}>↻ Reset</button>
          </div>
        ` : ''}

        ${this._converterLog ? html`<div class="log ${this._converterLog.includes('❌') ? 'error' : this._converterLog.includes('✅') ? 'success' : ''}">${this._converterLog}</div>` : ''}
      </ha-card>
    `;
  }
}

if (!customElements.get("snapmaker-converter-card")) {
  customElements.define("snapmaker-converter-card", SnapmakerConverterCard);
}

// ==========================================
// REGISTER CARDS IN HOME ASSISTANT UI
// ==========================================
window.customCards = window.customCards || [];

if (!window.customCards.some(card => card.type === "snapmaker-status-card")) {
  window.customCards.push({
    type: "snapmaker-status-card",
    name: "Snapmaker: Status",
    description: "Live camera, ETA, and progress for the U1.",
    preview: true
  });
}

if (!window.customCards.some(card => card.type === "snapmaker-spool-card")) {
  window.customCards.push({
    type: "snapmaker-spool-card",
    name: "Snapmaker: Spools & Tools",
    description: "Manage toolheads and filament spools for the U1.",
    preview: true
  });
}

if (!window.customCards.some(card => card.type === "snapmaker-control-card")) {
  window.customCards.push({
    type: "snapmaker-control-card",
    name: "Snapmaker: Control Panel",
    description: "Jog controls, extruder controls, and Klipper terminal.",
    preview: true
  });
}

if (!window.customCards.some(card => card.type === "snapmaker-storage-card")) {
  window.customCards.push({
    type: "snapmaker-storage-card",
    name: "Snapmaker: Storage & Launch",
    description: "Manage G-Code files and launch prints.",
    preview: true
  });
}

if (!window.customCards.some(card => card.type === "snapmaker-converter-card")) {
  window.customCards.push({
    type: "snapmaker-converter-card",
    name: "Snapmaker: 3MF Converter",
    description: "Convert Bambu Lab 3MF to Snapmaker U1.",
    preview: true
  });
}