const express = require('express');
const db = require('../config/database');
const { authenticateToken } = require('./auth');

const router = express.Router();

// Get all clients
router.get('/', async (req, res) => {
  try {
    const result = await db.query(
      'SELECT id, name, area, contact_person, email, phone, join_date, created_at FROM clients ORDER BY name ASC'
    );

    res.json({
      success: true,
      count: result.rows.length,
      clients: result.rows
    });
  } catch (error) {
    console.error('Get clients error:', error);
    res.status(500).json({ error: 'Failed to fetch clients' });
  }
});

// Get single client by ID
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const result = await db.query(
      'SELECT * FROM clients WHERE id = $1',
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Client not found' });
    }

    res.json({
      success: true,
      client: result.rows[0]
    });
  } catch (error) {
    console.error('Get client error:', error);
    res.status(500).json({ error: 'Failed to fetch client' });
  }
});

// Create new client
router.post('/', async (req, res) => {
  try {
    const { name, area, contact_person, email, phone } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'Client name is required' });
    }

    const result = await db.query(
      `INSERT INTO clients (name, area, contact_person, email, phone) 
       VALUES ($1, $2, $3, $4, $5) 
       RETURNING *`,
      [name, area || null, contact_person || null, email || null, phone || null]
    );

    res.status(201).json({
      success: true,
      message: 'Client created successfully',
      client: result.rows[0]
    });
  } catch (error) {
    console.error('Create client error:', error);
    
    // Handle unique constraint violation (duplicate email)
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Email already exists' });
    }
    
    res.status(500).json({ error: 'Failed to create client' });
  }
});

// Update client
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, area, contact_person, email, phone } = req.body;

    const result = await db.query(
      `UPDATE clients 
       SET name = COALESCE($1, name),
           area = COALESCE($2, area),
           contact_person = COALESCE($3, contact_person),
           email = COALESCE($4, email),
           phone = COALESCE($5, phone)
       WHERE id = $6
       RETURNING *`,
      [name, area, contact_person, email, phone, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Client not found' });
    }

    res.json({
      success: true,
      message: 'Client updated successfully',
      client: result.rows[0]
    });
  } catch (error) {
    console.error('Update client error:', error);
    
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Email already exists' });
    }
    
    res.status(500).json({ error: 'Failed to update client' });
  }
});

// Delete client
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const result = await db.query(
      'DELETE FROM clients WHERE id = $1 RETURNING *',
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Client not found' });
    }

    res.json({
      success: true,
      message: 'Client deleted successfully',
      client: result.rows[0]
    });
  } catch (error) {
    console.error('Delete client error:', error);
    res.status(500).json({ error: 'Failed to delete client' });
  }
});

// Bulk import clients
router.post('/bulk-import', async (req, res) => {
  const client = await db.pool.connect();
  
  try {
    const { clients } = req.body;

    if (!Array.isArray(clients) || clients.length === 0) {
      return res.status(400).json({ error: 'Clients array is required' });
    }

    await client.query('BEGIN');

    let imported = 0;
    let updated = 0;
    let errors = 0;

    for (const c of clients) {
      try {
        if (!c.name && !c.email) {
          errors++;
          continue;
        }

        if (c.email) {
          // Upsert by email
          const result = await client.query(
            `INSERT INTO clients (name, area, contact_person, email, phone)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (email) DO UPDATE SET
               name = EXCLUDED.name,
               area = EXCLUDED.area,
               contact_person = EXCLUDED.contact_person,
               phone = EXCLUDED.phone
             RETURNING (xmax = 0) AS inserted`,
            [c.name, c.area || null, c.contact_person || null, c.email, c.phone || null]
          );

          if (result.rows[0].inserted) {
            imported++;
          } else {
            updated++;
          }
        } else {
          // Insert without email
          await client.query(
            `INSERT INTO clients (name, area, contact_person, email, phone)
             VALUES ($1, $2, $3, $4, $5)`,
            [c.name, c.area || null, c.contact_person || null, null, c.phone || null]
          );
          imported++;
        }
      } catch (err) {
        console.error('Error importing client:', err);
        errors++;
      }
    }

    await client.query('COMMIT');

    res.json({
      success: true,
      message: 'Bulk import completed',
      imported,
      updated,
      errors,
      total: clients.length
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Bulk import error:', error);
    res.status(500).json({ error: 'Failed to import clients' });
  } finally {
    client.release();
  }
});

// Search clients
router.get('/search/:query', async (req, res) => {
  try {
    const { query } = req.params;
    const searchPattern = `%${query}%`;

    const result = await db.query(
      `SELECT * FROM clients 
       WHERE name ILIKE $1 
          OR area ILIKE $1 
          OR contact_person ILIKE $1 
          OR email ILIKE $1 
          OR phone ILIKE $1
       ORDER BY name ASC`,
      [searchPattern]
    );

    res.json({
      success: true,
      count: result.rows.length,
      clients: result.rows
    });
  } catch (error) {
    console.error('Search clients error:', error);
    res.status(500).json({ error: 'Failed to search clients' });
  }
});

module.exports = router;
