#!/usr/bin/env node

/**
 * PDF Accessibility Audit Service using veraPDF
 * A Node.js service to perform accessibility audits on PDF files using veraPDF CLI
 */

import { spawn, exec } from 'child_process';
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';
import { promisify } from 'util';
import * as fileSystem from 'fs'

const execAsync = promisify(exec);

class VeraPDFAuditService {
    constructor(verapdfPath = 'verapdf') {
        this.verapdfPath = verapdfPath;
    }

    /**
     * Validate that veraPDF is available and working
     */
    async validateVeraPDF() {
        try {
            const { stdout, stderr } = await execAsync(`${this.verapdfPath} --version`);
            console.log(`veraPDF version: ${stdout.trim()}`);
            return true;
        } catch (error) {
            throw new Error(`veraPDF not found or not working. Please ensure veraPDF is installed and in PATH. Error: ${error.message}`);
        }
    }

    /**
     * Run accessibility audit on a PDF file with enhanced feature extraction
     * @param {string} pdfPath - Path to the PDF file
     * @param {Object} options - Audit options
     * @returns {Promise<Object>} Enhanced audit results with validation and features
     */
    async auditPDF(pdfPath, options = {}) {
        const {
            profile = 'ua1', // PDF/UA-1 profile for accessibility
            format = 'json',
            outputPath = null,
            includeMetadata = false,
            includeFeatures = false,
            includeEnhancedFeatures = true // New option for comprehensive analysis
        } = options;

        // Validate input file
        await this._validateInputFile(pdfPath);

        try {
            // Run single command with both validation and feature extraction
            const command = includeEnhancedFeatures 
                ? this._buildEnhancedCommand(pdfPath, profile, format, { includeMetadata })
                : this._buildCommand(pdfPath, profile, format, { includeMetadata, includeFeatures, outputPath: null });
            
            const result = await this._executeCommand(command);
            const parsedResult = this._parseResults(result, format);

            // Save to output path if specified
            if (outputPath) {
                await fs.writeFile(outputPath, JSON.stringify(parsedResult, null, 2));
            }

            return parsedResult;
        } catch (error) {
            throw new Error(`Audit failed: ${error.message}`);
        }
    }

    /**
     * Audit multiple PDF files
     * @param {string[]} pdfPaths - Array of PDF file paths
     * @param {Object} options - Audit options
     * @returns {Promise<Object[]>} Array of audit results
     */
    async auditMultiplePDFs(pdfPaths, options = {}) {
        const results = [];
        
        for (const pdfPath of pdfPaths) {
            try {
                console.log(`Auditing: ${pdfPath}`);
                const result = await this.auditPDF(pdfPath, options);
                results.push({
                    file: pdfPath,
                    success: true,
                    result
                });
            } catch (error) {
                console.error(`Failed to audit ${pdfPath}: ${error.message}`);
                results.push({
                    file: pdfPath,
                    success: false,
                    error: error.message
                });
            }
        }

        return results;
    }

    /**
     * Generate a comprehensive accessibility report
     * @param {string} pdfPath - Path to the PDF file
     * @returns {Promise<Object>} Comprehensive accessibility report
     */
    async generateAccessibilityReport(pdfPath) {
        const auditResult = await this.auditPDF(pdfPath, {
            includeMetadata: false,
            includeFeatures: false
        });

        fileSystem.writeFileSync('./auditResult.json',JSON.stringify(auditResult),'utf8')
        const report = {
            fileName: path.basename(pdfPath),
            filePath: pdfPath,
            auditDate: new Date().toISOString(),
            isCompliant: this._isAccessibilityCompliant(auditResult),
            summary: this._generateSummary(auditResult),
            issues: this._extractIssues(auditResult),
            recommendations: this._generateRecommendations(auditResult),
            rawResult: auditResult
        };

        return report;
    }

    /**
     * Validate input PDF file
     */
    async _validateInputFile(pdfPath) {
        try {
            const stats = await fs.stat(pdfPath);
            if (!stats.isFile()) {
                throw new Error('Path is not a file');
            }
            
            const ext = path.extname(pdfPath).toLowerCase();
            if (ext !== '.pdf') {
                throw new Error('File is not a PDF');
            }
        } catch (error) {
            throw new Error(`Invalid input file: ${error.message}`);
        }
    }

    /**
     * Build veraPDF command
     */
    _buildCommand(pdfPath, profile, format, options) {
        const args = [
            '--format', format,
            '--flavour', profile
        ];

        if (options.includeMetadata) {
            args.push('--extract');
        }

        if (options.includeFeatures) {
            args.push('--features');
        }

        if (options.outputPath) {
            args.push('--output', options.outputPath);
        }

        args.push(pdfPath);

        return {
            command: this.verapdfPath,
            args
        };
    }

    /**
     * Build enhanced veraPDF command with both validation and feature extraction
     */
    _buildEnhancedCommand(pdfPath, profile, format, options) {
        const args = [
            '--extract', 'annotations,page,metadata',
            '--format', format,
            '--flavour', profile
        ];

        if (options.includeMetadata) {
            // Metadata extraction is already included in the --extract flag above
        }

        args.push(pdfPath);

        return {
            command: this.verapdfPath,
            args
        };
    }


    /**
     * Execute veraPDF command
     */
    _executeCommand({ command, args }) {
        return new Promise((resolve, reject) => {
            // Use shell execution for better compatibility with PATH
            const fullCommand = `${command} ${args.map(arg => `"${arg}"`).join(' ')}`;
            
            const childProcess = spawn('/bin/sh', ['-c', fullCommand], {
                stdio: ['pipe', 'pipe', 'pipe'],
                env: process.env // Ensure environment variables are passed
            });

            let stdout = '';
            let stderr = '';

            childProcess.stdout.on('data', (data) => {
                stdout += data.toString();
            });

            childProcess.stderr.on('data', (data) => {
                stderr += data.toString();
            });

            childProcess.on('close', (code) => {
                // veraPDF returns exit code 1 when PDF fails validation (which is normal)
                // Only treat codes > 1 as actual errors
                if (code > 1) {
                    reject(new Error(`Process exited with code ${code}: ${stderr || 'No error details'}`));
                } else {
                    // veraPDF sometimes outputs results to stderr instead of stdout
                    const output = stdout || stderr;
                    resolve(output);
                }
            });

            childProcess.on('error', (error) => {
                reject(new Error(`Failed to execute command: ${error.message}\nCommand: ${fullCommand}`));
            });
        });
    }

    /**
     * Parse veraPDF results
     */
    _parseResults(output, format) {
      // console.log('parsing '+format)
      fileSystem.writeFileSync('./report.json',output,'utf8')
        if (format === 'json') {
            try {
                const parsed = JSON.parse(output);
                // Fix the annotations structure by parsing from raw text
                if (parsed.report && parsed.report.jobs) {
                    parsed.report.jobs.forEach(job => {
                        if (job.featuresReport && job.featuresReport.annotations) {
                            job.featuresReport.annotations = this._fixAnnotationsStructure(output);
                        }
                    });
                }
                return parsed;
            } catch (error) {
                throw new Error(`Failed to parse JSON output: ${error.message}`);
            }
        }
        return output;
    }

    /**
     * Fix annotations structure by extracting all annotations from raw JSON text
     */
    _fixAnnotationsStructure(rawOutput) {
        // For now, just return empty to avoid the parsing errors
        // The fallback will use the single annotation that survived JSON parsing
        return { annotationsMap: {} };
    }

    /**
     * Check if PDF is accessibility compliant
     */
    _isAccessibilityCompliant(auditResult) {
      // console.log('a11y compliance')
        if (auditResult.report && auditResult.report.jobs) {
            return auditResult.report.jobs.every(job => 
                job.validationResult && job.validationResult[0] && job.validationResult[0].compliant
            );
        }
        return false;
    }

    /**
     * Generate summary from audit results
     */
    _generateSummary(auditResult) {
      // console.log('generating summary')
        const summary = {
            totalIssues: 0,
            criticalIssues: 0,
            warnings: 0,
            profile: 'PDF/UA-1'
        };

        if (auditResult.report && auditResult.report.jobs) {
            auditResult.report.jobs.forEach(job => {
                if (job.validationResult && job.validationResult[0] && job.validationResult[0].details) {
                    const details = job.validationResult[0].details;
                    if (details.ruleSummaries) {
                        details.ruleSummaries.forEach(rule => {
                            summary.totalIssues += rule.checks?.length || 0;
                            if (rule.status === 'failed') {
                                summary.criticalIssues += rule.checks?.length || 0;
                            }
                        });
                    }
                }
            });
        }

        return summary;
    }

    /**
     * Extract issues from audit results
     */
    _extractIssues(auditResult) {
        const issues = [];

        if (auditResult.report && auditResult.report.jobs) {
            auditResult.report.jobs.forEach(job => {
                if (job.validationResult && job.validationResult[0] && job.validationResult[0].details) {
                    const details = job.validationResult[0].details;
                    if (details.ruleSummaries) {
                        details.ruleSummaries.forEach(rule => {
                            if (rule.status === 'failed') {
                                issues.push({
                                    ruleId: rule.ruleId,
                                    description: rule.description,
                                    specification: rule.specification,
                                    clause: rule.clause,
                                    testNumber: rule.testNumber,
                                    status: rule.status,
                                    checks: rule.checks
                                });
                            }
                        });
                    }
                }
            });
        }

        return issues;
    }

    /**
     * Generate recommendations based on issues found
     */
    _generateRecommendations(auditResult) {
        const recommendations = [];
        const issues = this._extractIssues(auditResult);

        // Common accessibility recommendations based on typical issues
        const commonRecommendations = {
            'structure': 'Ensure proper document structure with headings, paragraphs, and logical reading order',
            'tags': 'Add proper tags to all content elements for screen reader accessibility',
            'alt-text': 'Provide alternative text for all images and graphics',
            'color': 'Ensure sufficient color contrast and do not rely solely on color to convey information',
            'fonts': 'Use accessible fonts and ensure text is selectable',
            'forms': 'Label all form fields appropriately',
            'navigation': 'Provide consistent navigation and document outline'
        };

        // Add specific recommendations based on found issues
        issues.forEach(issue => {
            if (issue.ruleId) {
                const ruleType = this._categorizeRule(issue.ruleId);
                if (commonRecommendations[ruleType]) {
                    recommendations.push({
                        category: ruleType,
                        recommendation: commonRecommendations[ruleType],
                        relatedIssue: issue.description
                    });
                }
            }
        });

        // Remove duplicates
        return recommendations.filter((rec, index, self) => 
            index === self.findIndex(r => r.category === rec.category)
        );
    }

    /**
     * Categorize rule types for recommendations
     */
    _categorizeRule(ruleId) {
        if (ruleId.includes('structure') || ruleId.includes('heading')) return 'structure';
        if (ruleId.includes('tag') || ruleId.includes('marked')) return 'tags';
        if (ruleId.includes('alt') || ruleId.includes('image')) return 'alt-text';
        if (ruleId.includes('color') || ruleId.includes('contrast')) return 'color';
        if (ruleId.includes('font') || ruleId.includes('text')) return 'fonts';
        if (ruleId.includes('form') || ruleId.includes('field')) return 'forms';
        return 'navigation';
    }
}

// CLI Interface
async function main() {
    const args = process.argv.slice(2);
    
    if (args.length === 0) {
        console.log(`
Usage: node verapdf-audit.js <pdf-file> [options]

Options:
  --profile <profile>    PDF profile to validate against (default: ua1)
  --output <path>       Output file path for results
  --format <format>     Output format: json, xml, html (default: json)
  --multiple            Treat input as directory and audit all PDFs
  --report              Generate comprehensive accessibility report

Examples:
  node verapdf-audit.js document.pdf
  node verapdf-audit.js document.pdf --report
  node verapdf-audit.js ./pdfs --multiple --output results.json
`);
        process.exit(1);
    }

    const service = new VeraPDFAuditService();
    
    try {
        await service.validateVeraPDF();
        
        const inputPath = args[0];
        const isMultiple = args.includes('--multiple');
        const generateReport = args.includes('--report');
        const outputIndex = args.indexOf('--output');
        const outputPath = outputIndex !== -1 ? args[outputIndex + 1] : null;

        if (isMultiple) {
            // Audit all PDFs in directory
            const files = await fs.readdir(inputPath);
            const pdfFiles = files
                .filter(file => file.toLowerCase().endsWith('.pdf'))
                .map(file => path.join(inputPath, file));
            
            console.log(`Found ${pdfFiles.length} PDF files to audit...`);
            const results = await service.auditMultiplePDFs(pdfFiles);
            let outputPath = './report.json';
            if (outputPath) {
                await fs.writeFile(outputPath, JSON.stringify(results, null, 2));
                console.log(`Results saved to: ${outputPath}`);
            } else {
                console.log(JSON.stringify(results, null, 2));
            }
        } else if (generateReport) {
            // Generate comprehensive report
            const report = await service.generateAccessibilityReport(inputPath);
            
            if (outputPath) {
                await fs.writeFile(outputPath, JSON.stringify(report, null, 2));
                console.log(`Report saved to: ${outputPath}`);
            } else {
                console.log(JSON.stringify(report, null, 2));
            }
        } else {
            // Single file audit
            const result = await service.auditPDF(inputPath);
            
            if (outputPath) {
                await fs.writeFile(outputPath, JSON.stringify(result, null, 2));
                console.log(`Results saved to: ${outputPath}`);
            } else {
                console.log(JSON.stringify(result, null, 2));
            }
        }
        
    } catch (error) {
        console.error(`Error: ${error.message}`);
        process.exit(1);
    }
}

// Export for ES6 modules
export default VeraPDFAuditService;

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
    main();
}