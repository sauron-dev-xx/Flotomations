/**
 * Cross-user task assignment (order + category).
 * Rules:
 *  - same orderId + category cannot be assigned twice (open or done still blocks re-assign)
 *  - max 5 assignments per assignee per category per calendar day (local)
 */
(function (global) {
  const KEY = 'flotomations_tasks_v1';
  const DAILY_LIMIT = 5;

  const CATEGORIES = [
    { id: 'confirmation', label: 'Confirmation' },
    { id: 'refund_entry', label: 'Refund entry' },
    { id: 'refund', label: 'Refund' },
    { id: 'debit_note', label: 'Debit note' },
    { id: 'verification', label: 'Verification' },
    { id: 'so_creation', label: 'SO creation' },
    { id: 'qc', label: 'QC' },
    { id: 'dispatch_assistance', label: 'Dispatch assistance' },
  ];

  function load() {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '{"tasks":[]}');
    } catch {
      return { tasks: [] };
    }
  }
  function save(data) {
    localStorage.setItem(KEY, JSON.stringify(data));
  }
  function uid() {
    return 't_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }
  function dayKey(d) {
    const x = d instanceof Date ? d : new Date(d || Date.now());
    const p = (n) => String(n).padStart(2, '0');
    return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
  }
  function normOrder(id) {
    return String(id || '').trim().toUpperCase();
  }

  function listTasks() {
    return (load().tasks || [])
      .slice()
      .sort((a, b) => String(b.assignedAt || '').localeCompare(String(a.assignedAt || '')));
  }

  function tasksForUser(email) {
    const em = String(email || '').toLowerCase();
    return listTasks().filter(
      (t) => t.assigneeEmail === em || t.assignerEmail === em
    );
  }

  function countToday(assigneeEmail, category, day) {
    const em = String(assigneeEmail || '').toLowerCase();
    const dk = day || dayKey(new Date());
    return listTasks().filter(
      (t) =>
        t.assigneeEmail === em &&
        t.category === category &&
        dayKey(t.assignedAt) === dk &&
        t.status !== 'cancelled'
    ).length;
  }

  function findDuplicate(orderId, category) {
    const oid = normOrder(orderId);
    return listTasks().find(
      (t) =>
        normOrder(t.orderId) === oid &&
        t.category === category &&
        t.status !== 'cancelled'
    );
  }

  function assignTask({
    orderId,
    category,
    assigneeEmail,
    assigneeName,
    assignerEmail,
    assignerName,
    note,
  }) {
    const oid = normOrder(orderId);
    const cat = String(category || '').trim();
    const to = String(assigneeEmail || '').toLowerCase();
    if (!oid) return { ok: false, error: 'Order ID is required' };
    if (!CATEGORIES.some((c) => c.id === cat)) {
      return { ok: false, error: 'Pick a valid task category' };
    }
    if (!to) return { ok: false, error: 'Pick an assignee' };

    const dup = findDuplicate(oid, cat);
    if (dup) {
      return {
        ok: false,
        error: `Order ${oid} is already assigned under “${cat}” to ${dup.assigneeName || dup.assigneeEmail}`,
        existing: dup,
      };
    }

    const used = countToday(to, cat);
    if (used >= DAILY_LIMIT) {
      return {
        ok: false,
        error: `Daily limit reached: ${assigneeName || to} already has ${DAILY_LIMIT} “${cat}” tasks today`,
        used,
        limit: DAILY_LIMIT,
      };
    }

    const data = load();
    const task = {
      id: uid(),
      orderId: oid,
      category: cat,
      assigneeEmail: to,
      assigneeName: assigneeName || to,
      assignerEmail: String(assignerEmail || '').toLowerCase(),
      assignerName: assignerName || assignerEmail,
      note: String(note || '').trim(),
      status: 'open',
      assignedAt: new Date().toISOString(),
      day: dayKey(new Date()),
    };
    data.tasks = data.tasks || [];
    data.tasks.unshift(task);
    save(data);
    return { ok: true, task, remainingToday: DAILY_LIMIT - used - 1 };
  }

  function setStatus(taskId, status, email) {
    const data = load();
    const task = (data.tasks || []).find((t) => t.id === taskId);
    if (!task) return { ok: false, error: 'Task not found' };
    const em = String(email || '').toLowerCase();
    // assignee, assigner, or later UI gates admin
    task.status = status;
    task.updatedAt = new Date().toISOString();
    task.updatedBy = em;
    save(data);
    return { ok: true, task };
  }

  function cancelTask(taskId, email, canModerate) {
    const data = load();
    const task = (data.tasks || []).find((t) => t.id === taskId);
    if (!task) return { ok: false, error: 'Task not found' };
    const em = String(email || '').toLowerCase();
    if (
      !canModerate &&
      task.assignerEmail !== em &&
      task.assigneeEmail !== em
    ) {
      return { ok: false, error: 'Not allowed' };
    }
    task.status = 'cancelled';
    task.updatedAt = new Date().toISOString();
    save(data);
    return { ok: true, task };
  }

  global.FlotoTasks = {
    CATEGORIES,
    DAILY_LIMIT,
    listTasks,
    tasksForUser,
    countToday,
    findDuplicate,
    assignTask,
    setStatus,
    cancelTask,
  };
})(window);
