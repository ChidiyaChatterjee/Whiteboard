import { useNavigate } from 'react-router-dom'
import { createBoard, loadBoards, saveBoards } from '../../../services/boardStorage'

const templates = [
  { title: 'System map', code: 'SYS / 01', accent: '#456CE5' },
  { title: 'Workshop flow', code: 'WRK / 02', accent: '#E98C72' },
  { title: 'Decision tree', code: 'DEC / 03', accent: '#9DBB9D' },
  { title: 'Project brief', code: 'PRJ / 04', accent: '#B9A7D8' },
]

export function TemplatesPage() {
  const navigate = useNavigate()
  const createTemplateBoard = (title: string) => {
    const board = createBoard(title)
    saveBoards([board, ...loadBoards()])
    navigate(`/board/${board.id}`)
  }
  return (
    <main className="simple-page">
      <header className="simple-header">
        <button className="app-wordmark" type="button" onClick={() => navigate('/dashboard')}>
          <span /> WHITEBOARD
        </button>
        <button type="button" onClick={() => navigate('/dashboard')}>Close</button>
      </header>
      <section className="template-content">
        <span className="section-kicker">Library / 12 templates</span>
        <h1>Templates</h1>
        <div className="template-list">
          {templates.map((template) => (
            <button type="button" key={template.title} onClick={() => createTemplateBoard(template.title)}>
              <div className="template-sheet">
                <i style={{ background: template.accent }} />
                <i style={{ borderColor: template.accent }} />
                <i style={{ borderColor: template.accent }} />
              </div>
              <strong>{template.title}</strong>
              <span>{template.code}</span>
            </button>
          ))}
        </div>
      </section>
    </main>
  )
}
