import { useEffect, useMemo, useState, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import type { Project, User } from '../App';

interface BoardProps {
  token: string;
}

interface Column {
  id: string;
  project_id: string;
  name: string;
  key: string;
  position: number;
  archived_at: string | null;
  created_at: string;
}

interface Task {
  id: string;
  project_id: string;
  title: string;
  description: string | null;
  column_id: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

interface Comment {
  id: string;
  task_id: string;
  body: string;
  created_by: string;
  created_at: string;
}

interface HistoryItem {
  id: string;
  task_id: string;
  action: string;
  payload: string;
  message: string;
  actor: string;
  created_at: string;
}

export function Board({ token }: BoardProps) {
  const { project: projectId } = useParams<{ project: string }>();
  const navigate = useNavigate();
  const [user, setUser] = useState<User | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [columns, setColumns] = useState<Column[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [columnInputs, setColumnInputs] = useState<Record<string, string>>({});
  const [newColumnName, setNewColumnName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [editingColumn, setEditingColumn] = useState<string | null>(null);
  const [editColumnName, setEditColumnName] = useState('');
  const [openMenuColumn, setOpenMenuColumn] = useState<string | null>(null);

  const fetchHistory = useCallback(async () => {
    if (!projectId) return;
    try {
      const res = await fetch(`/api/projects/${projectId}/history`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as { history: HistoryItem[] };
      setHistory(data.history);
    } catch {
      // ignore background refresh errors
    }
  }, [projectId, token]);

  useEffect(() => {
    const eventSource = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
    eventSource.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.type === 'task_created' || message.type === 'task_updated') {
        const payload = message.payload as Task;
        if (payload.project_id !== projectId) return;
        setTasks((prev) => {
          const existing = prev.find((t) => t.id === payload.id);
          if (existing) {
            return prev.map((t) => (t.id === payload.id ? payload : t));
          }
          return [payload, ...prev];
        });
        fetchHistory();
      }
      if (message.type === 'comment_created') {
        const payload = message.payload as Comment;
        setComments((prev) => {
          if (selectedTask && selectedTask.id === payload.task_id) {
            return [...prev, payload];
          }
          return prev;
        });
        fetchHistory();
      }
    };
    return () => eventSource.close();
  }, [projectId, selectedTask, fetchHistory]);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setLoading(true);

    fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })
      .then(async (meRes) => {
        if (!meRes.ok) throw new Error('Failed to load user');
        const meData = (await meRes.json()) as { user: User };
        if (cancelled) return;
        setUser(meData.user);

        const orgsRes = await fetch('/api/orgs', { headers: { Authorization: `Bearer ${token}` } });
        const orgsData = (await orgsRes.json()) as { orgs: { slug: string }[] };
        if (cancelled) return;

        const projectRequests = await Promise.all(
          orgsData.orgs.map((o) =>
            fetch(`/api/orgs/${o.slug}/projects`, { headers: { Authorization: `Bearer ${token}` } })
          )
        );
        const projectLists = (await Promise.all(
          projectRequests.map((r) => r.json() as Promise<{ projects: Project[] }>)
        )) as { projects: Project[] }[];
        const allProjects = projectLists.flatMap((p) => p.projects);
        if (cancelled) return;
        setProjects(allProjects);

        const found = allProjects.find((p) => p.id === projectId);
        if (!found) {
          setLoading(false);
          return;
        }
        setProject(found);

        const [tasksRes, columnsRes, historyRes] = await Promise.all([
          fetch(`/api/projects/${found.id}/tasks`, { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`/api/projects/${found.id}/columns`, { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`/api/projects/${found.id}/history`, { headers: { Authorization: `Bearer ${token}` } }),
        ]);

        const tasksData = (await tasksRes.json()) as { tasks: Task[] };
        const columnsData = (await columnsRes.json()) as { columns: Column[] };
        const historyData = (await historyRes.json()) as { history: HistoryItem[] };
        if (cancelled) return;
        setTasks(tasksData.tasks);
        setColumns(columnsData.columns);
        setHistory(historyData.history);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message);
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, projectId]);

  const tasksByColumn = useMemo(() => {
    const grouped: Record<string, Task[]> = {};
    for (const col of columns) {
      grouped[col.id] = [];
    }
    for (const task of tasks) {
      if (!grouped[task.column_id]) {
        grouped[task.column_id] = [];
      }
      grouped[task.column_id].push(task);
    }
    return grouped;
  }, [tasks, columns]);

  const handleProjectChange = (nextProjectId: string) => {
    navigate(`/projects/${nextProjectId}`);
  };

  const createTask = async (e: React.FormEvent, title: string, columnId?: string) => {
    e.preventDefault();
    if (!project || !title.trim()) return;
    const targetColumnId = columnId || columns[0]?.id;
    if (!targetColumnId) {
      setError('No list available');
      return;
    }
    const res = await fetch(`/api/projects/${project.id}/tasks`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title, column_id: targetColumnId }),
    });
    const data = (await res.json()) as { task: Task; error?: string };
    if (!res.ok) {
      setError(data.error || 'Failed to create task');
      return;
    }
    setTasks((prev) => [data.task, ...prev]);
    fetchHistory();
  };

  const moveTaskToColumn = async (taskId: string, columnId: string) => {
    const res = await fetch(`/api/tasks/${taskId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ column_id: columnId }),
    });
    const data = (await res.json()) as { task: Task; error?: string };
    if (!res.ok) {
      setError(data.error || 'Failed to move task');
      return;
    }
    setTasks((prev) => prev.map((t) => (t.id === taskId ? data.task : t)));
    fetchHistory();
  };

  const createColumn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!project || !newColumnName.trim()) return;
    let key = newColumnName
      .toLowerCase()
      .trim()
      .replace(/[\s_]+/g, '-')
      .replace(/[/?#&%<>{}|\\^~\[\]`@"'+=]+/g, '')
      .replace(/^-+|-+$/g, '');
    if (!key) {
      key = `list-${crypto.randomUUID().slice(0, 8)}`;
    }
    const res = await fetch(`/api/projects/${project.id}/columns`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: newColumnName.trim(), key }),
    });
    const data = (await res.json()) as { column: Column; error?: string };
    if (!res.ok) {
      setError(data.error || 'Failed to create list');
      return;
    }
    setColumns((prev) => [...prev, data.column]);
    setNewColumnName('');
  };

  const startRenameColumn = (col: Column) => {
    setEditingColumn(col.id);
    setEditColumnName(col.name);
    setOpenMenuColumn(null);
  };

  const renameColumn = async (e: React.FormEvent, columnId: string) => {
    e.preventDefault();
    if (!project || !editColumnName.trim()) return;
    const res = await fetch(`/api/projects/${project.id}/columns/${columnId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: editColumnName.trim() }),
    });
    const data = (await res.json()) as { column: Column; error?: string };
    if (!res.ok) {
      setError(data.error || 'Failed to rename list');
      return;
    }
    setColumns((prev) => prev.map((c) => (c.id === columnId ? data.column : c)));
    setEditingColumn(null);
    setEditColumnName('');
  };

  const archiveColumn = async (columnId: string) => {
    if (!project) return;
    if (!confirm('Archive this empty list?')) return;
    const res = await fetch(`/api/projects/${project.id}/columns/${columnId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setError(data.error || 'Failed to archive list');
      return;
    }
    setColumns((prev) => prev.filter((c) => c.id !== columnId));
    setOpenMenuColumn(null);
  };

  const moveColumn = async (columnId: string, direction: 'left' | 'right') => {
    if (!project) return;
    const res = await fetch(`/api/projects/${project.id}/columns/${columnId}/position`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ direction }),
    });
    const data = (await res.json()) as { columns?: Column[]; error?: string };
    if (!res.ok) {
      setError(data.error || 'Failed to move list');
      return;
    }
    if (data.columns) {
      setColumns(data.columns);
    }
    setOpenMenuColumn(null);
  };

  const reorderColumns = async (fromId: string, toId: string) => {
    if (!project || fromId === toId) return;
    const fromIndex = columns.findIndex((c) => c.id === fromId);
    const toIndex = columns.findIndex((c) => c.id === toId);
    if (fromIndex === -1 || toIndex === -1) return;

    const reordered = [...columns];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);
    const orderedIds = reordered.map((c) => c.id);
    setColumns(reordered);

    try {
      const res = await fetch(`/api/projects/${project.id}/columns/reorder`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ordered_ids: orderedIds }),
      });
      const data = (await res.json()) as { columns?: Column[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to reorder');
      if (data.columns) setColumns(data.columns);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reorder lists');
      const res = await fetch(`/api/projects/${project.id}/columns`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { columns: Column[] };
      setColumns(data.columns);
    }
  };

  const openTask = (task: Task) => {
    setSelectedTask(task);
    setNewComment('');
    fetch(`/api/tasks/${task.id}/comments`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json() as Promise<{ comments: Comment[] }>)
      .then((data) => setComments(data.comments))
      .catch((err) => setError(err.message));
  };

  const addComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask || !newComment.trim()) return;
    const res = await fetch(`/api/tasks/${selectedTask.id}/comments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ body: newComment }),
    });
    const data = (await res.json()) as { comment: Comment; error?: string };
    if (!res.ok) {
      setError(data.error || 'Failed to add comment');
      return;
    }
    setComments((prev) => [...prev, data.comment]);
    setNewComment('');
    fetchHistory();
  };

  const isAi = (name: string) => !name.includes('@');

  const actionLabel = (action: string) => {
    switch (action) {
      case 'created':
        return 'created a task';
      case 'column_changed':
        return 'moved a task';
      case 'commented':
        return 'added a comment';
      default:
        return action;
    }
  };

  const handleTaskDragStart = (e: React.DragEvent, taskId: string) => {
    setDraggingTaskId(taskId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleTaskDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleTaskDrop = (e: React.DragEvent, columnId: string) => {
    e.preventDefault();
    if (!draggingTaskId) return;
    const task = tasks.find((t) => t.id === draggingTaskId);
    if (task && task.column_id !== columnId) {
      moveTaskToColumn(task.id, columnId);
    }
    setDraggingTaskId(null);
  };

  if (loading) {
    return (
      <div className="board">
        <p className="muted">Loading...</p>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="board">
        <div className="empty-state">
          <p>Board not found.</p>
          <Link to="/dashboard" className="button primary">Back to Dashboard</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="board">
      <div className="board-header">
        <div className="board-title">
          <h2>{project.name}</h2>
          <select value={project.id} onChange={(e) => handleProjectChange(e.target.value)}>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <form
          onSubmit={(e) => {
            createTask(e, newTaskTitle);
            setNewTaskTitle('');
          }}
          className="inline-form"
        >
          <input
            type="text"
            value={newTaskTitle}
            onChange={(e) => setNewTaskTitle(e.target.value)}
            placeholder="Add a new task..."
          />
          <button type="submit" disabled={!newTaskTitle.trim()} className="primary">
            Add Task
          </button>
        </form>
      </div>

      {error && <div className="alert error">{error}</div>}

      <div className="columns-scroll">
        <div className="columns">
          {columns.map((col, index) => (
            <div
              key={col.id}
              className="column"
            >
              <div className="column-header">
                {editingColumn === col.id ? (
                  <form onSubmit={(e) => renameColumn(e, col.id)} className="column-rename-form" onDragStart={(e) => e.stopPropagation()}>
                    <input
                      type="text"
                      value={editColumnName}
                      onChange={(e) => setEditColumnName(e.target.value)}
                      onBlur={() => setEditingColumn(null)}
                      onDragStart={(e) => e.stopPropagation()}
                      autoFocus
                    />
                  </form>
                ) : (
                  <h3>{col.name}</h3>
                )}
                <span className="column-count">{tasksByColumn[col.id]?.length ?? 0}</span>
                <div className="column-menu" onDragStart={(e) => e.stopPropagation()}>
                  <button
                    className="column-menu-btn"
                    onClick={() => setOpenMenuColumn(openMenuColumn === col.id ? null : col.id)}
                  >
                    ⋮
                  </button>
                  {openMenuColumn === col.id && (
                    <div className="column-menu-dropdown">
                      <button onClick={() => startRenameColumn(col)}>Rename</button>
                      <button onClick={() => moveColumn(col.id, 'left')} disabled={index === 0}>
                        ← Move left
                      </button>
                      <button onClick={() => moveColumn(col.id, 'right')} disabled={index === columns.length - 1}>
                        Move right →
                      </button>
                      <button
                        onClick={() => archiveColumn(col.id)}
                        disabled={(tasksByColumn[col.id]?.length ?? 0) > 0}
                        title={
                          (tasksByColumn[col.id]?.length ?? 0) > 0
                            ? 'Only empty lists can be archived'
                            : 'Archive this list'
                        }
                      >
                        Archive
                      </button>
                    </div>
                  )}
                </div>
              </div>
              <div
                className="column-cards"
                onDragOver={handleTaskDragOver}
                onDrop={(e) => handleTaskDrop(e, col.id)}
              >
                {tasksByColumn[col.id]?.map((task) => (
                  <div
                    key={task.id}
                    className={`card ${draggingTaskId === task.id ? 'dragging' : ''}`}
                    draggable
                    onDragStart={(e) => handleTaskDragStart(e, task.id)}
                    onClick={() => openTask(task)}
                    role="button"
                    tabIndex={0}
                  >
                    <div className="card-meta">
                      <span className={`card-author ${isAi(task.created_by) ? 'ai' : 'human'}`}>
                        {isAi(task.created_by) ? '🤖 AI' : '👤 You'}
                      </span>
                      <time>{new Date(task.created_at).toLocaleDateString()}</time>
                    </div>
                    <p className="card-title">{task.title}</p>
                    {task.description && <p className="card-description">{task.description}</p>}
                  </div>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const title = columnInputs[col.id]?.trim();
                  if (!title) return;
                  createTask(e, title, col.id);
                  setColumnInputs((prev) => ({ ...prev, [col.id]: '' }));
                }}
                className="column-quick-add"
                onDragStart={(e) => e.stopPropagation()}
              >
                <input
                  type="text"
                  value={columnInputs[col.id] ?? ''}
                  onChange={(e) => setColumnInputs((prev) => ({ ...prev, [col.id]: e.target.value }))}
                  onClick={(e) => e.stopPropagation()}
                  onDragStart={(e) => e.stopPropagation()}
                  placeholder={`+ Add to ${col.name}`}
                />
              </form>
            </div>
          ))}
          <div className="column add-column">
            <form onSubmit={createColumn} className="add-column-form">
              <input
                type="text"
                value={newColumnName}
                onChange={(e) => setNewColumnName(e.target.value)}
                placeholder="New list"
              />
              <button type="submit" disabled={!newColumnName.trim()}>
                + Add List
              </button>
            </form>
          </div>
        </div>
      </div>

      <section className="history-section">
        <h3>Activity</h3>
        {history.length === 0 ? (
          <p className="muted">No recent activity.</p>
        ) : (
          <ul className="timeline">
            {history.map((h) => (
              <li key={h.id} className="timeline-item">
                <div className="timeline-marker" />
                <div className="timeline-content">
                  <p>{h.message || `${h.actor} ${actionLabel(h.action)}`}</p>
                  <time>{new Date(h.created_at).toLocaleString()}</time>
                  <pre>{h.payload}</pre>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {selectedTask && (
        <div className="modal-overlay" onClick={() => setSelectedTask(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{selectedTask.title}</h3>
              <button className="close" onClick={() => setSelectedTask(null)}>
                ×
              </button>
            </div>
            <div className="modal-body">
              {selectedTask.description && <p>{selectedTask.description}</p>}
              <p className="muted">
                Created by {isAi(selectedTask.created_by) ? 'AI' : selectedTask.created_by} on{' '}
                {new Date(selectedTask.created_at).toLocaleString()}
              </p>

              <h4>Comments</h4>
              {comments.length === 0 ? (
                <p className="muted">No comments yet.</p>
              ) : (
                <ul className="comment-list">
                  {comments.map((c) => (
                    <li key={c.id}>
                      <strong>{c.created_by}</strong>
                      <time>{new Date(c.created_at).toLocaleString()}</time>
                      <p>{c.body}</p>
                    </li>
                  ))}
                </ul>
              )}
              <form onSubmit={addComment} className="inline-form">
                <input
                  type="text"
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder="Add a comment..."
                />
                <button type="submit" disabled={!newComment.trim()}>
                  Comment
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
