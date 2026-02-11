// routes/plants.js
const express = require('express');
const router = express.Router();
const Plant = require('../models/Plant');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Multer configuration for image upload
const storage = multer.diskStorage({
  destination: function(req, file, cb) {
    const uploadDir = 'uploads/plants';
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: function(req, file, cb) {
    cb(null, Date.now() + '-' + file.originalname);
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
  fileFilter: function(req, file, cb) {
    const filetypes = /jpeg|jpg|png|webp/;
    const extname = filetypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = filetypes.test(file.mimetype);
    
    if (mimetype && extname) {
      return cb(null, true);
    } else {
      cb(new Error('Only image files are allowed!'));
    }
  }
});

// @route   GET /api/plants
// @desc    Get all plants with filtering, sorting, and pagination
// @access  Public
router.get('/', async (req, res) => {
  try {
    const { 
      category, 
      minPrice, 
      maxPrice, 
      search, 
      sort, 
      page = 1, 
      limit = 12,
      featured,
      inStock 
    } = req.query;

    // Build query
    let query = {};

    if (category && category !== 'All') {
      query.category = category;
    }

    if (minPrice || maxPrice) {
      query.price = {};
      if (minPrice) query.price.$gte = Number(minPrice);
      if (maxPrice) query.price.$lte = Number(maxPrice);
    }

    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } },
        { scientificName: { $regex: search, $options: 'i' } }
      ];
    }

    if (featured === 'true') {
      query.featured = true;
    }

    if (inStock === 'true') {
      query.inStock = true;
      query.stock = { $gt: 0 };
    }

    // Sorting
    let sortOption = {};
    if (sort === 'price-low') sortOption.price = 1;
    else if (sort === 'price-high') sortOption.price = -1;
    else if (sort === 'name') sortOption.name = 1;
    else if (sort === 'newest') sortOption.createdAt = -1;
    else sortOption.createdAt = -1; // default

    // Pagination
    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    const plants = await Plant.find(query)
      .sort(sortOption)
      .skip(skip)
      .limit(limitNum);

    const total = await Plant.countDocuments(query);

    res.json({
      success: true,
      count: plants.length,
      total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
      plants
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ 
      success: false, 
      message: 'Server Error',
      error: error.message 
    });
  }
});

// @route   GET /api/plants/:id
// @desc    Get single plant by ID
// @access  Public
router.get('/:id', async (req, res) => {
  try {
    const plant = await Plant.findById(req.params.id).populate('reviews.user', 'name avatar');
    
    if (!plant) {
      return res.status(404).json({ 
        success: false, 
        message: 'Plant not found' 
      });
    }

    res.json({
      success: true,
      plant
    });
  } catch (error) {
    console.error(error);
    if (error.kind === 'ObjectId') {
      return res.status(404).json({ 
        success: false, 
        message: 'Plant not found' 
      });
    }
    res.status(500).json({ 
      success: false, 
      message: 'Server Error',
      error: error.message 
    });
  }
});

// @route   POST /api/plants
// @desc    Create a new plant (Admin only)
// @access  Private/Admin
router.post('/', upload.array('images', 5), async (req, res) => {
  try {
    const plantData = JSON.parse(req.body.data || '{}');
    
    // Add uploaded images
    if (req.files && req.files.length > 0) {
      plantData.images = req.files.map(file => ({
        url: `/uploads/plants/${file.filename}`,
        alt: plantData.name || 'Plant image'
      }));
    }

    const plant = new Plant(plantData);
    await plant.save();

    res.status(201).json({
      success: true,
      message: 'Plant created successfully',
      plant
    });
  } catch (error) {
    console.error(error);
    res.status(400).json({ 
      success: false, 
      message: 'Failed to create plant',
      error: error.message 
    });
  }
});

// @route   PUT /api/plants/:id
// @desc    Update a plant (Admin only)
// @access  Private/Admin
router.put('/:id', upload.array('images', 5), async (req, res) => {
  try {
    const updateData = JSON.parse(req.body.data || '{}');
    
    // Add new uploaded images
    if (req.files && req.files.length > 0) {
      const newImages = req.files.map(file => ({
        url: `/uploads/plants/${file.filename}`,
        alt: updateData.name || 'Plant image'
      }));
      
      updateData.images = updateData.images ? 
        [...updateData.images, ...newImages] : newImages;
    }

    const plant = await Plant.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true, runValidators: true }
    );

    if (!plant) {
      return res.status(404).json({ 
        success: false, 
        message: 'Plant not found' 
      });
    }

    res.json({
      success: true,
      message: 'Plant updated successfully',
      plant
    });
  } catch (error) {
    console.error(error);
    res.status(400).json({ 
      success: false, 
      message: 'Failed to update plant',
      error: error.message 
    });
  }
});

// @route   DELETE /api/plants/:id
// @desc    Delete a plant (Admin only)
// @access  Private/Admin
router.delete('/:id', async (req, res) => {
  try {
    const plant = await Plant.findById(req.params.id);
    
    if (!plant) {
      return res.status(404).json({ 
        success: false, 
        message: 'Plant not found' 
      });
    }

    // Delete associated images
    if (plant.images && plant.images.length > 0) {
      plant.images.forEach(img => {
        const imagePath = path.join(__dirname, '..', img.url);
        if (fs.existsSync(imagePath)) {
          fs.unlinkSync(imagePath);
        }
      });
    }

    await Plant.findByIdAndDelete(req.params.id);

    res.json({
      success: true,
      message: 'Plant deleted successfully'
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ 
      success: false, 
      message: 'Server Error',
      error: error.message 
    });
  }
});

// @route   POST /api/plants/:id/review
// @desc    Add a review to a plant
// @access  Public
router.post('/:id/review', async (req, res) => {
  try {
    const { name, rating, comment } = req.body;
    
    const plant = await Plant.findById(req.params.id);
    
    if (!plant) {
      return res.status(404).json({ 
        success: false, 
        message: 'Plant not found' 
      });
    }

    const review = {
      name,
      rating: Number(rating),
      comment,
      date: Date.now()
    };

    plant.reviews.push(review);
    
    // Update rating
    plant.rating.count = plant.reviews.length;
    plant.rating.average = plant.reviews.reduce((acc, item) => item.rating + acc, 0) / plant.reviews.length;

    await plant.save();

    res.status(201).json({
      success: true,
      message: 'Review added successfully',
      plant
    });
  } catch (error) {
    console.error(error);
    res.status(400).json({ 
      success: false, 
      message: 'Failed to add review',
      error: error.message 
    });
  }
});

module.exports = router;
