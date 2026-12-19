      const app = document.getElementById('app');
      if (typeof matchMedia === 'function' && matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)').matches) {
        document.addEventListener?.('pointermove', event => {
          const node=event.target.closest('.button,.mini-button,.entry,.hero-actions a,.sample,.flow-pause,.verify button');
          if (!node) return;
          const rect=node.getBoundingClientRect();
          node.style.setProperty('--lx', (event.clientX-rect.left)+'px');
          node.style.setProperty('--ly', (event.clientY-rect.top)+'px');
        },{passive:true});
      }
      function showHome() {
        const home = document.getElementById('home');
        app.hidden = true;
        home.hidden = false;
        document.title = 'MsgSync · 多台设备，一个收件箱。';
        const routes = home.querySelectorAll('.routes button');
        for (const button of routes) {
          button.addEventListener('click', () => {
            for (const route of routes) {
              route.setAttribute('aria-pressed', String(route === button));
              document.getElementById(route.getAttribute('aria-controls')).hidden = route !== button;
            }
          });
        }

        // Duplicate each phrase at a fixed pitch, then travel exactly one pitch per loop.
        // Native SVG keeps the glyphs on the curve and can pause away from the viewport.
        function startFlow() {
          const pause = home.querySelector('.flow-pause');
          const streams = home.querySelectorAll('.stream');
          const reduced = matchMedia('(prefers-reduced-motion: reduce)');
          const narrow = matchMedia('(max-width:920px)');
          let visible = true;
          function syncMotion() {
            for (const svg of streams) {
              const running = visible && !document.hidden && !reduced.matches &&
                pause.getAttribute('aria-pressed') !== 'true' &&
                svg.classList.contains('compact-stream') === narrow.matches;
              if (running) svg.unpauseAnimations();
              else svg.pauseAnimations();
              if (reduced.matches) svg.setCurrentTime(0);
            }
          }
          for (const svg of streams) {
            const compact = svg.classList.contains('compact-stream');
            for (const text of svg.querySelectorAll('text')) {
              const incoming = text.classList.contains('incoming');
              const pitch = compact ? (incoming ? 44 : 32) : (incoming ? 25 : 17);
              const original = text.querySelector('textPath');
              const origin = parseFloat(original.getAttribute('startOffset'));
              const phrase = text.cloneNode(true);
              // Also cover the far edge when the original phrase is leaving the frame.
              for (let n=-2; n<=2; n++) {
                const offset=origin+n*pitch;
                if (offset>100 || offset+2*pitch<0) continue;
                const line = n===0 ? text : phrase.cloneNode(true);
                if (line!==text) {
                  line.classList.add('repeat');
                  svg.appendChild(line);
                }
                const path = line.querySelector('textPath');
                const animation = document.createElementNS('http://www.w3.org/2000/svg','animate');
                animation.setAttribute('attributeName','startOffset');
                animation.setAttribute('from',offset+'%');
                animation.setAttribute('to',(offset+pitch)+'%');
                animation.setAttribute('dur',incoming?'7s':'5s');
                animation.setAttribute('repeatCount','indefinite');
                path.appendChild(animation);
              }
            }
          }
          pause.addEventListener('click',()=>{
            const paused = pause.getAttribute('aria-pressed')!=='true';
            pause.setAttribute('aria-pressed',String(paused));
            pause.setAttribute('aria-label',paused?'继续流动':'暂停流动');
            syncMotion();
          });
          reduced.addEventListener('change',syncMotion);
          narrow.addEventListener('change',syncMotion);
          document.addEventListener('visibilitychange',syncMotion);
          new IntersectionObserver(([entry])=>{ visible=entry.isIntersecting; syncMotion(); }).observe(home.querySelector('.flow'));
          syncMotion();
        }
        // The demo never reads clipboard contents or listens outside its button.
        const demo = home.querySelector('.demo');
        function demoStep(step) {
          demo.dataset.step = step;
          const pasting = step === 'paste';
          demo.querySelector('.demo-title span').textContent =
            pasting ? '已复制，试试粘贴' : step === 'done' ? '已粘贴示例验证码' : '短信验证码';
          demo.querySelector('.sample span').textContent =
            pasting ? '模拟粘贴' : step === 'done' ? '再试一次' : '复制验证码';
          demo.querySelector('kbd').hidden = !pasting;
          demo.querySelector('#sample-code').setAttribute('aria-hidden',String(pasting));
        }
        const sample = home.querySelector('.sample');
        if (sample) {
          if (home.querySelector('.flow-pause')) startFlow();
          if (/Mac/.test(navigator.platform)) sample.querySelector('kbd').textContent = '⌘ + V';
          sample.addEventListener('keydown',event=>{
            if (demo.dataset.step==='paste' && (event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='v') {
              event.preventDefault();
              demoStep('done');
            }
          });
        }

        let hideFeedback;
        const feedback = home.querySelector('.home-feedback');
        function announce(text) {
          clearTimeout(hideFeedback);
          feedback.textContent = text;
          hideFeedback = setTimeout(() => { feedback.textContent = ''; }, 2800);
        }
        for (const button of home.querySelectorAll('[data-clip]')) {
          button.addEventListener('click', async () => {
            const source = document.getElementById(button.dataset.clip);
            if (button === sample && demo.dataset.step !== 'copy') {
              demoStep(demo.dataset.step === 'paste' ? 'done' : 'copy');
              return;
            }
            try {
              await navigator.clipboard.writeText(source.textContent.trim());
              if (button === sample) {
                clearTimeout(hideFeedback);
                feedback.textContent = '';
                if (source.classList.contains('manual')) {
                  source.classList.remove('manual');
                  source.replaceChildren(...Array.from(source.textContent, digit => {
                    const cell = document.createElement('span');
                    cell.textContent = digit;
                    return cell;
                  }));
                }
                demoStep('paste');
                button.focus({preventScroll:true});
              } else {
                announce('已复制提示词，可粘贴给 AI Agent');
              }
            } catch {
              const details = source.closest('details');
              if (details) details.open = true;
              if (button === sample) {
                // Copying six separate grid cells manually can introduce line breaks.
                source.textContent = source.textContent.trim();
                source.classList.add('manual');
              }
              window.getSelection().selectAllChildren(source);
              announce('无法自动复制，请手动复制选中的内容');
            }
          });
        }
      }


showHome()
