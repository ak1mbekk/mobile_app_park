(() => {
  const overscanRows = 2;

  window.createParkCatalogWindow = (grid, makeCard) => {
    const mounted = new Map();
    let items = [];
    let active = false;
    let layout = null;
    let frame = 0;

    function position(card, index, columns) {
      card.style.gridRowStart = Math.floor(index / columns) + 1;
      card.style.gridColumnStart = index % columns + 1;
    }

    // Empty grid tracks reserve each row's height without retaining its cards.
    function measure() {
      const width = grid.getBoundingClientRect().width;
      if (!width) return null;
      const style = getComputedStyle(grid);
      const columns = Number(style.getPropertyValue('--catalog-columns'));
      const photoHeightRatio = Number(style.getPropertyValue('--catalog-photo-height-ratio'));
      const captionHeight = parseFloat(style.getPropertyValue('--catalog-caption-height'));
      const cardWidth = (width - parseFloat(style.columnGap) * (columns - 1)) / columns;
      const rowHeight = cardWidth * photoHeightRatio + captionHeight;
      const rowCount = Math.ceil(items.length / columns);
      grid.style.gridTemplateRows = rowCount ? `repeat(${rowCount}, ${rowHeight}px)` : 'none';
      for (const [index, card] of mounted) position(card, index, columns);
      return {width, columns, stride:rowHeight + parseFloat(style.rowGap)};
    }

    function render(requiredIndex = -1) {
      if (!active) return;
      layout ??= measure();
      if (!layout) return;

      const {columns, stride} = layout;
      const gridTop = grid.getBoundingClientRect().top;
      const viewport = window.visualViewport;
      const top = (viewport?.offsetTop ?? 0) - gridTop;
      const bottom = top + (viewport?.height ?? window.innerHeight);
      const first = Math.max(0, Math.floor(top / stride) - overscanRows) * columns;
      const end = Math.min(items.length, (Math.ceil(bottom / stride) + overscanRows) * columns);
      const wanted = new Set();
      for (let index = first; index < end; index++) wanted.add(index);

      // Preserve keyboard focus when a wheel or touch gesture moves it offscreen.
      const focused = document.activeElement;
      const focusedIndex = Number(focused?.dataset?.catalogIndex);
      if (mounted.get(focusedIndex) === focused) wanted.add(focusedIndex);
      if (requiredIndex >= 0 && requiredIndex < items.length) wanted.add(requiredIndex);

      for (const [index, card] of mounted) {
        if (wanted.has(index)) continue;
        card.remove();
        mounted.delete(index);
      }
      let next = null;
      for (const index of [...wanted].sort((a,b) => b - a)) {
        let card = mounted.get(index);
        if (!card) {
          card = makeCard(items[index]);
          card.dataset.catalogIndex = index;
          position(card, index, columns);
          grid.insertBefore(card, next);
          mounted.set(index, card);
        }
        next = card;
      }
      return mounted.get(requiredIndex);
    }

    function schedule() {
      if (!active || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        render();
      });
    }

    function invalidate() {
      layout = null;
      schedule();
    }

    function clear() {
      mounted.clear();
      grid.replaceChildren();
    }

    function focus(index, scrollTop) {
      const restoringScroll = Number.isFinite(scrollTop);
      if (restoringScroll) window.scrollTo(0, scrollTop);
      const card = render(index);
      if (!card) return;
      card.focus({preventScroll:true});
      const {top, bottom} = card.getBoundingClientRect();
      if (!restoringScroll || bottom <= 0 || top >= window.innerHeight) card.scrollIntoView({block:'nearest'});
      schedule();
    }

    grid.addEventListener('keydown', event => {
      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
      const index = Number(event.target.dataset.catalogIndex);
      if (mounted.get(index) !== event.target) return;
      const next = index + (event.shiftKey ? -1 : 1);
      if (next < 0 || next >= items.length || mounted.has(next)) return;
      event.preventDefault();
      focus(next);
    });
    grid.addEventListener('focusout', schedule);
    window.addEventListener('scroll', schedule, {passive:true});
    window.addEventListener('resize', invalidate);
    window.visualViewport?.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('scroll', schedule, {passive:true});
    new ResizeObserver(([entry]) => {
      if (active && Math.abs(entry.contentRect.width - (layout?.width ?? 0)) > 0.01) invalidate();
    }).observe(grid);

    return {
      setItems(next) {
        items = next;
        clear();
        layout = null;
        render();
      },
      show() {
        active = true;
        render();
      },
      hide() {
        if (!active) return;
        active = false;
        layout = null;
        grid.style.removeProperty('grid-template-rows');
        clear();
      },
      focus,
    };
  };
})();
