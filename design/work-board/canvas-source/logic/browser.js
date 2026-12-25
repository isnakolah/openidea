  /* ---------- browser ---------- */
  vBrowser() {
    const S = this.state, you = S.driver === 'You', running = S.running && S.mode !== 'empty';
    const flags = (s) => ({ isOk: s === 'ok', isBad: false, isNone: false, isNow: s === 'now' });
    const steps = [['Opened the menu at 22:30', '15:18', 'ok'], ['Sees \u201cClosed now\u201d and the opening time', '15:18', 'ok'], ['Adding a dish is switched off', '15:19', 'ok'], [you ? 'You are driving. The Tester waits.' : 'Trying \u201cOrder for tomorrow\u201d', 'now', 'now']];
    return { br: {
      url: S.url, typeUrl: (e) => this.set({ url: e.target.value }), reload: () => this.toast('Reloaded.'),
      device: (e) => this.openMenu(e, 'Device', [this.item('Phone, 393', null, { checked: true }), this.item('Small phone, 320', null), this.item('Tablet, 820', null), this.item('Desktop, 1280', null)]),
      running, stopped: !running, start: () => this.set({ running: true, mode: 'normal' }),
      who: this.who(you ? 'Y' : 'T'), driving: you ? 'You are driving' : 'The Tester is driving', live: !you, take: you ? 'Hand Back' : 'Take Over', toggle: () => this.set({ driver: you ? 'Tester' : 'You' }),
      showA: S.choice !== 'B', showB: S.choice === 'B', openTask: () => this.openTask(52),
      steps: steps.map(([text, time, s]) => Object.assign({ text, time, c: s === 'now' ? 'var(--strong)' : 'var(--fg)' }, flags(s))),
    } };
  }
