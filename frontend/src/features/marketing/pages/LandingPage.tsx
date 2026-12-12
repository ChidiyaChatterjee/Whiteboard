import { useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  ArrowUpRight,
  Circle,
  Diamond,
  Hand,
  MousePointer2,
  PenTool,
  Square,
  TextCursorInput,
} from 'lucide-react'

export function LandingPage() {
  const navigate = useNavigate()
  return (
    <main className="atelier-page">
      <header className="atelier-nav">
        <button className="atelier-wordmark" type="button" onClick={() => navigate('/')}>
          <span className="atelier-wordmark-symbol" aria-hidden="true" />
          <span>WHITEBOARD</span>
        </button>
        <nav aria-label="Primary">
          <button type="button" onClick={() => document.querySelector('#product')?.scrollIntoView({ behavior: 'smooth' })}>Product</button>
          <button type="button" onClick={() => navigate('/templates')}>Templates</button>
          <button type="button" onClick={() => document.querySelector('#about')?.scrollIntoView({ behavior: 'smooth' })}>About</button>
        </nav>
        <div className="atelier-nav-actions">
          <button type="button" onClick={() => navigate('/login')}>Log in</button>
          <button className="atelier-nav-primary" type="button" onClick={() => navigate('/dashboard')}>
            Start creating <ArrowUpRight size={14} />
          </button>
        </div>
      </header>

      <section className="atelier-hero" id="product">
        <div className="atelier-hero-copy">
          <div className="atelier-kicker">
            <span>Visual thinking workspace</span>
            <span>Edition 01</span>
          </div>
          <h1>MAKE YOUR<br /><em>THINKING</em><br />VISIBLE.</h1>
          <p>
            A visual workspace to explore ideas, understand complex systems,
            and turn questions into diagrams you can actually work with.
          </p>
          <div className="atelier-hero-actions">
            <button className="atelier-primary" type="button" onClick={() => navigate('/dashboard')}>
              Open your canvas <ArrowUpRight size={16} />
            </button>
            <button className="atelier-text-link" type="button" onClick={() => document.querySelector('#trace')?.scrollIntoView({ behavior: 'smooth' })}>
              Explore how it works <ArrowRight size={15} />
            </button>
          </div>
        </div>

        <div className="atelier-demo" aria-label="Interactive Whiteboard product demonstration">
          <div className="atelier-demo-bar">
            <div className="atelier-demo-mark"><span /> Untitled flow</div>
            <div className="atelier-demo-status">Saved</div>
            <div className="atelier-demo-dots"><i /><i /><i /></div>
          </div>
          <div className="atelier-demo-canvas">
            <aside className="atelier-mini-tools" aria-label="Canvas tools">
              <button className="is-active" type="button" aria-label="Select"><MousePointer2 size={14} /></button>
              <button type="button" aria-label="Hand"><Hand size={14} /></button>
              <button type="button" aria-label="Pen"><PenTool size={14} /></button>
              <button type="button" aria-label="Rectangle"><Square size={14} /></button>
              <button type="button" aria-label="Ellipse"><Circle size={14} /></button>
              <button type="button" aria-label="Diamond"><Diamond size={14} /></button>
              <button type="button" aria-label="Text"><TextCursorInput size={14} /></button>
            </aside>

            <div className="atelier-diagram">
              <div className="atelier-node atelier-node-client">
                <span>01</span>
                <strong>CLIENT</strong>
              </div>
              <div className="atelier-connector atelier-connector-one"><i /></div>
              <div className="atelier-node atelier-node-request">
                <span>02</span>
                <strong>API REQUEST</strong>
                <small>GET /ideas</small>
              </div>
              <div className="atelier-connector atelier-connector-two"><i /></div>
              <div className="atelier-node atelier-node-server">
                <span>03</span>
                <strong>SERVER</strong>
              </div>
              <div className="atelier-connector atelier-connector-three"><i /></div>
              <div className="atelier-node atelier-node-database">
                <span>04</span>
                <strong>DATABASE</strong>
              </div>
              <div className="atelier-selection" aria-hidden="true">
                <i /><i /><i /><i />
              </div>
              <div className="atelier-coordinate">X 842 — Y 316</div>
              <div className="atelier-note">Request enters<br />here <span>↗</span></div>
            </div>

            <div className="atelier-demo-inspector">
              <span>Selection</span>
              <strong>API Request</strong>
              <div><small>Fill</small><i className="atelier-fill" /></div>
              <div><small>Stroke</small><i className="atelier-stroke" /></div>
            </div>
          </div>
          <div className="atelier-demo-footer">
            <span>Scale 100%</span>
            <span>8 objects</span>
            <span>Trace: ready</span>
          </div>
        </div>
      </section>

      <section className="atelier-trace" id="trace">
        <div className="atelier-trace-copy">
          <span className="atelier-index">TRACE / 01</span>
          <h2>Ask a question.<br /><em>See how it works.</em></h2>
          <p>
            TRACE turns complicated questions into visual explanations you can
            explore, edit, and understand.
          </p>
        </div>
        <div className="atelier-trace-workbench">
          <div className="atelier-prompt">
            <span>Question</span>
            <strong>How does the internet work?</strong>
            <button type="button" aria-label="Submit question"><ArrowUpRight size={16} /></button>
          </div>
          <div className="atelier-trace-canvas">
            <div className="trace-structure">
              <div className="trace-node trace-node-browser">Browser</div>
              <div className="trace-route trace-route-a"><i /></div>
              <div className="trace-node trace-node-dns">DNS</div>
              <div className="trace-route trace-route-b"><i /></div>
              <div className="trace-node trace-node-server">Server</div>
              <div className="trace-route trace-route-c"><i /></div>
              <div className="trace-node trace-node-data">Data</div>
            </div>
            <div className="trace-caption">
              <span>1 / 4</span>
              <p>The browser asks for a route to the destination.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="atelier-features" id="about">
        <article className="atelier-feature atelier-feature-draw">
          <header>
            <span>01</span>
            <h2>DRAW<br />WITHOUT LIMITS</h2>
          </header>
          <div className="feature-draw-board">
            <div className="feature-cross feature-cross-a" />
            <div className="feature-cross feature-cross-b" />
            <div className="feature-pencil-line" />
            <div className="feature-hand-note">freehand</div>
          </div>
        </article>

        <article className="atelier-feature atelier-feature-connect">
          <header>
            <span>02</span>
            <h2>CONNECT<br />EVERY IDEA</h2>
          </header>
          <div className="feature-connect-diagram">
            <div className="feature-box feature-box-a">INPUT</div>
            <div className="feature-box feature-box-b">SYSTEM</div>
            <div className="feature-box feature-box-c">OUTPUT</div>
            <div className="feature-link feature-link-a" />
            <div className="feature-link feature-link-b" />
          </div>
        </article>

        <article className="atelier-feature atelier-feature-understand">
          <header>
            <span>03</span>
            <h2>UNDERSTAND<br />ANY SYSTEM</h2>
          </header>
          <div className="feature-explain-panel">
            <div className="feature-explain-toolbar">TRACE / EXPLAIN</div>
            <p>Authentication is the process of confirming who is making the request.</p>
            <div className="feature-explain-highlight" />
          </div>
        </article>

        <article className="atelier-feature atelier-feature-edit">
          <header>
            <span>04</span>
            <h2>MAKE IT<br />YOURS</h2>
          </header>
          <div className="feature-edit-board">
            <div className="feature-edit-node">Concept</div>
            <div className="feature-edit-node feature-edit-selected">Selected</div>
            <div className="feature-edit-handles"><i /><i /><i /><i /></div>
          </div>
        </article>
      </section>

      <section className="atelier-final">
        <div className="atelier-final-notation">
          <span>WHITEBOARD / ENDLESS CANVAS</span>
          <span>41° 54′ N — 87° 37′ W</span>
        </div>
        <h2>Every great idea<br />starts <em>somewhere.</em></h2>
        <p>Give your thoughts room to grow.</p>
        <button className="atelier-primary" type="button" onClick={() => navigate('/dashboard')}>
          Create your first board <ArrowUpRight size={16} />
        </button>
      </section>

      <footer className="atelier-footer">
        <button className="atelier-wordmark" type="button" onClick={() => navigate('/')}>
          <span className="atelier-wordmark-symbol" aria-hidden="true" />
          <span>WHITEBOARD</span>
        </button>
        <div>
          <span>Product</span>
          <button type="button" onClick={() => navigate('/dashboard')}>Canvas</button>
          <button type="button" onClick={() => navigate('/templates')}>Templates</button>
        </div>
        <div>
          <span>Resources</span>
          <button type="button" onClick={() => document.querySelector('#about')?.scrollIntoView({ behavior: 'smooth' })}>About</button>
          <button type="button" onClick={() => navigate('/settings')}>Settings</button>
        </div>
        <div>
          <span>Legal</span>
          <button type="button">Privacy</button>
          <button type="button">Terms</button>
        </div>
        <div className="atelier-footer-social">
          <span>Social</span>
          <a href="mailto:hello@whiteboard.local">Email</a>
        </div>
      </footer>
    </main>
  )
}
