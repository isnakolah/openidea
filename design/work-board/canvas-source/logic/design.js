  /* ---------- design: from the brief to what was built ---------- */
  vDesign() {
    const S = this.state, none = S.mode === 'empty';
    const choice = S.choice, step = S.dstep === undefined ? (choice ? 2 : 1) : S.dstep;
    const on = { bg: 'var(--tb-press)', fg: 'var(--strong)', cur: 'step' }, off = { bg: 'transparent', fg: 'var(--sec)', cur: 'false' };
    const built = S.pos === 4 && !!choice;
    const steps = ['Brief', 'Options', 'Chosen', 'Built'].map((label, i) => Object.assign({ label, link: i > 0, done: i === 0 || (i === 1 && !!choice) || (i === 2 && built) || (i === 3 && built), wait: i === 1 && !choice,
      go: () => { if (i >= 2 && !choice) return this.toast('Choose A or B first.'); if (i === 3 && !built) return this.toast('It is not built yet. The Builder starts when CRT-733 is back in Building.'); this.set({ dstep: i }); } }, i === step ? on : off));
    const pick = (c) => () => { this.set({ choice: c, dstep: 2 }); this.toast('Option ' + c + ' is chosen. The Builder has it.', () => this.set({ choice: null, dstep: 1 })); };
    const zoom = S.zoom || 100;
    const notes = [
      { n: 1, who: 'Designer', time: '15:10', text: 'The banner uses the warning colour the app already has for sold-out dishes.' },
      { n: 2, who: 'You', time: '15:12', text: 'Keep the button. Ordering for tomorrow is the point.' },
    ].map((n) => Object.assign(n, { edge: S.pin === n.n ? 'var(--accent)' : 'var(--line)' }));
    const L = (name, sub, ref, cur, warn) => ({ name, sub, ref, bg: cur ? 'var(--sel-off)' : 'none', cur: cur ? 'page' : 'false', subC: warn ? 'var(--warn)' : 'var(--muted)', pick: cur ? this.noop : () => this.toast('This sample follows one design. The others open the same way.') });
    return { ds: {
      none, some: !none,
      list: none ? [] : [L('Shop closed message', choice ? (built ? 'Built, matches' : 'Option ' + choice + ' chosen') : '2 options, waits for you', 'CRT-733', true, !choice), L('Photo menu', '3 screens, built', 'CRT-741'), L('Table plan', '2 screens, built', '#43'), L('Deposit at booking', 'Being drawn', '#50')],
      title: 'Shop closed message', ref: 'CRT-733', openTask: () => this.openTask(52),
      steps, zoom: zoom + '%', scale: zoom / 100, zoomIn: () => this.set({ zoom: Math.min(150, zoom + 10) }), zoomOut: () => this.set({ zoom: Math.max(60, zoom - 10) }),
      hasAsk: !choice && step === 1,
      isBrief: step === 0, isOptions: step === 1, isChosen: step === 2, isBuilt: step === 3,
      noChoice: !choice, choseA: choice === 'A', choseB: choice === 'B', showA: choice !== 'B', showB: choice === 'B',
      chooseA: pick('A'), chooseB: pick('B'),
      notes, pin1: () => this.set({ pin: 1 }), pin2: () => this.set({ pin: 2 }),
      addNote: () => this.toast('Click the design where the note belongs.'), change: () => this.askLead(52),
    } };
  }
