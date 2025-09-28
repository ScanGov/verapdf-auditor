import express from 'express';
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import VeraPDFAuditService from './verapdf-audit.js';
import AccessibilitySummarizer from './pdf-accessibility-summarizer.js';

const app = express();
const PORT = process.env.PORT || 3000;

// Initialize services
const auditService = new VeraPDFAuditService();
const summarizer = new AccessibilitySummarizer();

// Middleware
app.use(express.json());

/**
 * Download file from URL to temporary location
 */
async function downloadFile(url, tempPath) {
    const response = await fetch(url);
    
    if (!response.ok) {
        throw new Error(`Failed to download file: ${response.status} ${response.statusText}`);
    }
    
    // Get the response as an array buffer
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    
    // Write to file
    await fs.writeFile(tempPath, buffer);
    
    return tempPath;
}

/**
 * Generate unique temporary file path
 */
function generateTempPath(extension = '.pdf') {
    const randomName = crypto.randomBytes(16).toString('hex');
    return path.join(os.tmpdir(), `pdf-audit-${randomName}${extension}`);
}

/**
 * Clean up temporary file
 */
async function cleanup(filePath) {
    try {
        await fs.unlink(filePath);
    } catch (error) {
        console.warn(`Failed to cleanup temp file ${filePath}:`, error.message);
    }
}

/**
 * POST /audit
 * Body: { "url": "https://s3-bucket-url/path/to/file.pdf" }
 * Returns: JSON accessibility summary
 */
app.post('/audit', async (req, res) => {
    let tempPdfPath = null;
    
    try {
        const { url } = req.body;
        
        if (!url) {
            return res.status(400).json({
                error: 'Missing required field: url',
                message: 'Please provide a URL to a PDF file'
            });
        }
        
        // Validate URL format
        try {
            new URL(url);
        } catch (urlError) {
            return res.status(400).json({
                error: 'Invalid URL format',
                message: 'Please provide a valid URL'
            });
        }
        
        console.log(`Starting audit for: ${url}`);
        
        // Generate temporary file path
        tempPdfPath = generateTempPath();
        
        // Download the PDF file
        console.log(`Downloading to: ${tempPdfPath}`);
        await downloadFile(url, tempPdfPath);
        
        // Run the accessibility audit
        console.log('Running accessibility audit...');
        const auditResult = await auditService.auditPDF(tempPdfPath);
        
        // Generate summary
        console.log('Generating accessibility summary...');
        const summary = summarizer.summarizeAccessibility(auditResult);
        
        // Add metadata about the audit
        const response = {
            ...summary,
            metadata: {
                sourceUrl: url,
                auditDate: new Date().toISOString(),
                version: '1.0.0'
            }
        };
        
        console.log(`Audit completed successfully. Issues found: ${summary.overview.totalIssues}`);
        
        res.json(response);
        
    } catch (error) {
        console.error('Audit failed:', error);
        
        res.status(500).json({
            error: 'Audit failed',
            message: error.message,
            timestamp: new Date().toISOString()
        });
        
    } finally {
        // Clean up temporary file
        if (tempPdfPath) {
            await cleanup(tempPdfPath);
        }
    }
});

/**
 * GET /health
 * Health check endpoint
 */
app.get('/health', (req, res) => {
    res.json({
        status: 'healthy',
        timestamp: new Date().toISOString(),
        services: {
            veraPDF: 'available',
            summarizer: 'available'
        }
    });
});

/**
 * GET /
 * API documentation
 */
app.get('/', (req, res) => {
    res.json({
        name: 'PDF Accessibility Audit API',
        version: '1.0.0',
        description: 'API for auditing PDF accessibility using veraPDF',
        endpoints: {
            'POST /audit': {
                description: 'Audit PDF accessibility from URL',
                body: { url: 'https://example.com/file.pdf' },
                response: 'Accessibility summary with issues and recommendations'
            },
            'GET /health': {
                description: 'Health check endpoint',
                response: 'Service status'
            }
        }
    });
});

// Start server
app.listen(PORT, () => {
    console.log(`PDF Accessibility Audit API running on port ${PORT}`);
    console.log(`Health check: http://localhost:${PORT}/health`);
    console.log(`Documentation: http://localhost:${PORT}/`);
});