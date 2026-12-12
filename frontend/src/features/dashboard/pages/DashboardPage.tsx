import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Folder, Grid2X2, LayoutTemplate, MoreHorizontal, Plus, Search, Settings, Trash2 } from 'lucide-react'
import { createBoard, loadBoards, saveBoards } from '../../../services/boardStorage'

export function DashboardPage() {
  const navigate = useNavigate()
  const [boards, setBoards] = useState(loadBoards)
  const [query, setQuery] = useState('')
  const [menuId, setMenuId] = useState<string | null>(null)

  const visibleBoards = useMemo(
    () => boards.filter((board) => board.title.toLowerCase().includes(query.toLowerCase())),
    [boards, query],
  )

  const newBoard = () => {
    const board = createBoard()
    const next = [board, ...boards]
    saveBoards(next)
    setBoards(next)
    navigate(`/board/${board.id}`)
  }

  const renameBoard = (boardId: string) => {
    const current = boards.find((board) => board.id === boardId)
    if (!current) return
    const title = window.prompt('Board name', current.title)?.trim()
    if (!title) return
    const next = boards.map((board) =>
      board.id === boardId
        ? { ...board, title, updatedAt: new Date().toISOString() }
        : board,
    )
    saveBoards(next)
    setBoards(next)
    setMenuId(null)
  }

  const deleteBoard = (boardId: string) => {
    if (!window.confirm('Delete this board?')) return
    const next = boards.filter((board) => board.id !== boardId)
    saveBoards(next)
    setBoards(next)
    setMenuId(null)
  }

  return (
    <main className="app-page dashboard-page">
      <aside className="app-sidebar">
        <button className="app-wordmark" type="button" onClick={() => navigate('/dashboard')}>
          <span />
          WHITEBOARD
        </button>
        <nav aria-label="Primary navigation">
          <button className="is-active" type="button" onClick={() => navigate('/dashboard')}>
            <Grid2X2 size={16} /> Boards
          </button>
          <button type="button" onClick={() => navigate('/templates')}>
            <LayoutTemplate size={16} /> Templates
          </button>
        </nav>
        <div className="sidebar-spacer" />
        <button type="button" onClick={() => navigate('/settings')}>
          <Settings size={16} /> Settings
        </button>
      </aside>

      <section className="dashboard-content">
        <header className="dashboard-header">
          <div>
            <span className="section-kicker">Workspace / Personal</span>
            <h1>Boards</h1>
          </div>
          <button className="command-primary" type="button" onClick={newBoard}>
            <Plus size={16} /> New board
          </button>
        </header>

        <div className="dashboard-toolbar">
          <label className="search-field">
            <Search size={16} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search boards"
              aria-label="Search boards"
            />
          </label>
          <button type="button" className="folder-control">
            <Folder size={15} /> All boards
          </button>
        </div>

        {visibleBoards.length ? (
          <div className="board-list">
            {visibleBoards.map((board) => (
              <div className="board-row" key={board.id}>
                <button
                  className="board-row-open"
                  type="button"
                  onClick={() => navigate(`/board/${board.id}`)}
                >
                  <div className="board-thumbnail" aria-hidden="true">
                    {board.objects.slice(0, 5).map((object) => (
                      <span
                        key={object.id}
                        style={{
                          left: `${Math.min(82, Math.max(8, object.x / 8))}%`,
                          top: `${Math.min(78, Math.max(8, object.y / 7))}%`,
                          width: `${Math.min(28, Math.max(8, object.width / 8))}%`,
                        }}
                      />
                    ))}
                  </div>
                  <div className="board-row-copy">
                    <strong>{board.title}</strong>
                    <span>Edited {new Date(board.updatedAt).toLocaleDateString()}</span>
                  </div>
                </button>
                <button
                  className="board-row-menu"
                  type="button"
                  aria-label={`Actions for ${board.title}`}
                  onClick={() => setMenuId(menuId === board.id ? null : board.id)}
                >
                  <MoreHorizontal size={16} />
                </button>
                {menuId === board.id && (
                  <div className="board-context-menu" role="menu">
                    <button type="button" role="menuitem" onClick={() => renameBoard(board.id)}>Rename</button>
                    <button type="button" role="menuitem" onClick={() => deleteBoard(board.id)}>
                      <Trash2 size={14} /> Delete
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="board-empty">
            <div className="empty-notation">NEW / 001</div>
            <h2>Start a new line of thought.</h2>
            <p>Create a board, add a few shapes, and turn an idea into a working visual model.</p>
            <button className="command-primary" type="button" onClick={newBoard}>
              <Plus size={16} /> Create board
            </button>
          </div>
        )}
      </section>
    </main>
  )
}
