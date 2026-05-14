const express = require('express')
const router = express.Router()
const { getDb } = require('../db/init')
const { v4: uuidv4 } = require('uuid')

// Get all groups (hierarchical)
router.get('/', (req, res) => {
  try {
    const db = getDb()
    const groups = db.prepare('SELECT * FROM groups ORDER BY sort_order, name').all()
    
    // Build hierarchy
    const rootGroups = groups.filter(g => !g.parent_id)
    const buildTree = (parent) => {
      const children = groups.filter(g => g.parent_id === parent.id)
      return {
        ...parent,
        children: children.map(buildTree)
      }
    }
    const tree = rootGroups.map(buildTree)
    
    res.json({ success: true, data: tree, flat: groups })
  } catch (e) {
    res.status(500).json({ success: false, error: e.message })
  }
})

// Create group
router.post('/', (req, res) => {
  try {
    const db = getDb()
    const { name, parent_id, sort_order, color } = req.body
    
    if (!name) {
      return res.status(400).json({ success: false, error: 'name is required' })
    }
    
    const id = uuidv4()
    db.prepare(`
      INSERT INTO groups (id, name, parent_id, sort_order, color)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, name, parent_id || null, sort_order || 0, color || '#4a90d9')
    
    const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(id)
    res.json({ success: true, data: group })
  } catch (e) {
    res.status(500).json({ success: false, error: e.message })
  }
})

// Update group
router.put('/:id', (req, res) => {
  try {
    const db = getDb()
    const { id } = req.params
    const { name, parent_id, sort_order, color } = req.body
    
    const existing = db.prepare('SELECT * FROM groups WHERE id = ?').get(id)
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Group not found' })
    }
    
    db.prepare(`
      UPDATE groups SET name = ?, parent_id = ?, sort_order = ?, color = ?
      WHERE id = ?
    `).run(
      name ?? existing.name,
      parent_id ?? existing.parent_id,
      sort_order ?? existing.sort_order,
      color ?? existing.color,
      id
    )
    
    const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(id)
    res.json({ success: true, data: group })
  } catch (e) {
    res.status(500).json({ success: false, error: e.message })
  }
})

// Delete group (move repos to default)
router.delete('/:id', (req, res) => {
  try {
    const db = getDb()
    const { id } = req.params
    
    // Move repos to default group
    const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(id)
    if (!group) {
      return res.status(404).json({ success: false, error: 'Group not found' })
    }
    
    // Update repos that were in this group
    db.prepare(`UPDATE repos SET group_name = 'default' WHERE group_name = ?`).run(group.name)
    
    // Move child groups to parent
    db.prepare(`UPDATE groups SET parent_id = ? WHERE parent_id = ?`).run(group.parent_id, id)
    
    // Delete group
    db.prepare('DELETE FROM groups WHERE id = ?').run(id)
    
    res.json({ success: true })
  } catch (e) {
    res.status(500).json({ success: false, error: e.message })
  }
})

// Batch update repos in group
router.post('/:id/repos', (req, res) => {
  try {
    const db = getDb()
    const { id } = req.params
    const { repo_ids } = req.body // array of repo ids to add to this group
    
    const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(id)
    if (!group) {
      return res.status(404).json({ success: false, error: 'Group not found' })
    }
    
    if (repo_ids && Array.isArray(repo_ids)) {
      const stmt = db.prepare('UPDATE repos SET group_name = ? WHERE id = ?')
      for (const repoId of repo_ids) {
        stmt.run(group.name, repoId)
      }
    }
    
    res.json({ success: true })
  } catch (e) {
    res.status(500).json({ success: false, error: e.message })
  }
})

module.exports = router
