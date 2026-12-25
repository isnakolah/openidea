  renderVals() {
    const S = this.state;
    const theme = (this.props.theme || 'Islands Dark') === 'Islands Light' ? 'light' : 'dark';
    return Object.assign({
      theme, onKey: this.onKey, noop: this.noop,
      toWork: this.toWork, toBoard: this.toBoard, toDesign: this.toDesign, toBrowser: this.toBrowser, toHealth: this.toHealth, toStandup: this.toStandup, toTask: this.toTask, closeTask: this.closeTask, closeTool: this.closeTool,
      newTask: this.newTask, toggleDone: this.toggleDone, asideMenu: this.asideMenu, filterMenu: this.filterMenu, pause: this.pause,
      isWork: S.at === 'work', isBoard: S.at === 'work' && S.view === 'board',
      isWorkItem: S.at === 'task' || S.at === 'ticket', isOne: S.at === 'ticket' || (S.at === 'task' && S.tview === 'overview'),
      tabs: this.vTabs(), note: this.vNote(), menu: this.vMenu(), toast: this.vToast(),
    }, this.vBoard(), this.vTalk()/*MORE*/);
  }
