#!/usr/bin/env node

/**
 * PDF Accessibility Summarization Service
 * Analyzes veraPDF audit results and provides high-level accessibility insights
 */

import { promises as fs } from 'fs';
import path from 'path';

class AccessibilitySummarizer {
    constructor() {
        this.severityLevels = {
            CRITICAL: 'critical',
            HIGH: 'high', 
            MEDIUM: 'medium',
            LOW: 'low'
        };

        // Map veraPDF rule patterns to accessibility categories and severity
        this.accessibilityCategories = {
            // Document Structure
            structure: {
                name: 'Document Structure',
                description: 'Logical organization and tagging of document content',
                severity: this.severityLevels.CRITICAL,
                patterns: ['structure', 'tag', 'marked', 'StructTreeRoot']
            },
            
            // Alternative Text
            altText: {
                name: 'Alternative Text',
                description: 'Text alternatives for images and non-text content',
                severity: this.severityLevels.CRITICAL,
                patterns: ['alt', 'image', 'figure', 'Contents key', 'Alt entry']
            },
            
            // Navigation and Links
            navigation: {
                name: 'Navigation & Links',
                description: 'Link accessibility and document navigation',
                severity: this.severityLevels.HIGH,
                patterns: ['link', 'annotation', 'Link annotation', 'Tabs']
            },
            
            // Metadata and Identification
            metadata: {
                name: 'Metadata & Identification',
                description: 'Document metadata and accessibility identification',
                severity: this.severityLevels.MEDIUM,
                patterns: ['metadata', 'title', 'dc:title', 'PDF/UA', 'DisplayDocTitle']
            },
            
            // Typography and Fonts
            typography: {
                name: 'Typography & Fonts',
                description: 'Font accessibility and text rendering',
                severity: this.severityLevels.MEDIUM,
                patterns: ['font', 'CID', 'glyph', 'subset']
            },
            
            // Color and Contrast
            color: {
                name: 'Color & Contrast',
                description: 'Color usage and contrast requirements',
                severity: this.severityLevels.HIGH,
                patterns: ['color', 'contrast']
            }
        };

        // Common remediation strategies
        this.remediationStrategies = {
            structure: [
                'Add proper document structure with heading tags',
                'Ensure logical reading order',
                'Mark content with appropriate PDF tags',
                'Add StructTreeRoot to document catalog'
            ],
            altText: [
                'Add alternative text to all images',
                'Provide meaningful descriptions for graphics',
                'Add Contents or Alt entries to annotations',
                'Ensure decorative images are marked as artifacts'
            ],
            navigation: [
                'Add descriptive text to link annotations',
                'Ensure proper tab order for pages with annotations',
                'Tag links with appropriate structure elements',
                'Provide clear link purposes'
            ],
            metadata: [
                'Add document title to metadata',
                'Include PDF/UA identification in metadata',
                'Set DisplayDocTitle to true in ViewerPreferences',
                'Provide complete document metadata'
            ],
            typography: [
                'Ensure fonts are properly embedded',
                'Fix font subset identification issues',
                'Use accessible font choices',
                'Verify text is selectable'
            ],
            color: [
                'Ensure sufficient color contrast',
                'Do not rely solely on color to convey information',
                'Provide alternative indicators besides color'
            ]
        };
    }

    /**
     * Analyze veraPDF audit results and generate summary
     * @param {Object} auditResult - Raw veraPDF audit output
     * @returns {Object} Comprehensive accessibility summary
     */
    summarizeAccessibility(auditResult) {
        const summary = {
            overview: this._generateOverview(auditResult),
            topProblemAreas: this._getTopProblemAreas(this._categorizeIssues(auditResult), 5),
            failedElements: this._analyzeFailedElements(auditResult),
            toolSuggestions: this._generateToolSuggestions(auditResult)
        };

        return summary;
    }

    /**
     * Generate high-level overview
     */
    _generateOverview(auditResult) {
        const issues = this._extractAllIssues(auditResult);
        const categorized = this._categorizeIssues(auditResult);
        
        const totalIssues = issues.length;
        const criticalIssues = Object.values(categorized)
            .filter(cat => cat.severity === this.severityLevels.CRITICAL)
            .reduce((sum, cat) => sum + cat.issueCount, 0);

        return {
            totalIssues,
            criticalIssues,
            complianceStatus: totalIssues === 0 ? 'COMPLIANT' : 'NON_COMPLIANT',
            overallSeverity: this._determineOverallSeverity(categorized),
            estimatedComplexity: totalIssues < 10 ? 'LOW' : 
                                totalIssues < 50 ? 'MEDIUM' : 'HIGH'
        };
    }

    /**
     * Categorize issues by accessibility domain
     */
    _categorizeIssues(auditResult) {
        const issues = this._extractAllIssues(auditResult);
        const categorized = {};

        // Initialize categories
        Object.keys(this.accessibilityCategories).forEach(key => {
            categorized[key] = {
                ...this.accessibilityCategories[key],
                issues: [],
                issueCount: 0,
                affectedElements: new Set()
            };
        });

        // Categorize each issue
        issues.forEach(issue => {
            const category = this._determineIssueCategory(issue);
            if (category) {
                categorized[category].issues.push(issue);
                categorized[category].issueCount++;
                
                // Track affected elements
                if (issue.checks) {
                    issue.checks.forEach(check => {
                        if (check.context) {
                            categorized[category].affectedElements.add(check.context);
                        }
                    });
                }
            }
        });

        // Convert Sets to arrays for JSON serialization
        Object.keys(categorized).forEach(key => {
            categorized[key].affectedElements = Array.from(categorized[key].affectedElements);
        });

        return categorized;
    }

    /**
     * Determine which category an issue belongs to
     */
    _determineIssueCategory(issue) {
        const issueText = `${issue.description} ${issue.clause} ${JSON.stringify(issue.checks)}`.toLowerCase();
        
        for (const [categoryKey, category] of Object.entries(this.accessibilityCategories)) {
            if (category.patterns.some(pattern => issueText.includes(pattern.toLowerCase()))) {
                return categoryKey;
            }
        }
        
        return 'structure'; // Default fallback
    }

    /**
     * Prioritize remediation actions
     */
    _prioritizeActions(auditResult) {
        const categorized = this._categorizeIssues(auditResult);
        
        const actions = Object.entries(categorized)
            .filter(([_, category]) => category.issueCount > 0)
            .map(([key, category]) => ({
                category: key,
                name: category.name,
                severity: category.severity,
                issueCount: category.issueCount,
                impact: this._calculateImpact(category),
                effort: this._estimateCategoryEffort(category)
            }))
            .sort((a, b) => {
                // Sort by severity first, then by impact
                const severityOrder = { critical: 4, high: 3, medium: 2, low: 1 };
                if (severityOrder[a.severity] !== severityOrder[b.severity]) {
                    return severityOrder[b.severity] - severityOrder[a.severity];
                }
                return b.impact - a.impact;
            });

        return actions;
    }

    /**
     * Identify specific compliance gaps
     */
    _identifyComplianceGaps(auditResult) {
        const issues = this._extractAllIssues(auditResult);
        const gaps = [];

        // Check for fundamental structure issues
        if (issues.some(issue => issue.description.includes('StructTreeRoot'))) {
            gaps.push({
                type: 'FUNDAMENTAL_STRUCTURE',
                description: 'Document lacks basic accessibility structure',
                impact: 'Prevents screen readers from understanding document organization',
                priority: 'CRITICAL'
            });
        }

        // Check for missing metadata
        if (issues.some(issue => issue.description.includes('PDF/UA'))) {
            gaps.push({
                type: 'ACCESSIBILITY_IDENTIFICATION',
                description: 'Document not identified as accessible PDF',
                impact: 'Assistive technologies may not apply accessibility features',
                priority: 'HIGH'
            });
        }

        // Check for link accessibility
        const linkIssues = issues.filter(issue => 
            issue.description.toLowerCase().includes('link') ||
            issue.description.toLowerCase().includes('annotation')
        );
        if (linkIssues.length > 0) {
            gaps.push({
                type: 'NAVIGATION_BARRIERS',
                description: `${linkIssues.length} link accessibility issues found`,
                impact: 'Users cannot effectively navigate the document',
                priority: 'HIGH'
            });
        }

        return gaps;
    }

    /**
     * Generate remediation plan
     */
    _generateRemediationPlan(auditResult) {
        const categorized = this._categorizeIssues(auditResult);
        const plan = {
            phases: [],
            totalEstimatedHours: 0
        };

        // Phase 1: Critical issues
        const criticalCategories = Object.entries(categorized)
            .filter(([_, cat]) => cat.severity === this.severityLevels.CRITICAL && cat.issueCount > 0);
        
        if (criticalCategories.length > 0) {
            plan.phases.push({
                phase: 1,
                name: 'Critical Accessibility Fixes',
                description: 'Address fundamental accessibility barriers',
                categories: criticalCategories.map(([key, cat]) => ({
                    category: key,
                    name: cat.name,
                    actions: this.remediationStrategies[key] || []
                })),
                estimatedHours: criticalCategories.reduce((sum, [key, cat]) => 
                    sum + this._estimateCategoryEffort(cat), 0)
            });
        }

        // Phase 2: High priority issues
        const highCategories = Object.entries(categorized)
            .filter(([_, cat]) => cat.severity === this.severityLevels.HIGH && cat.issueCount > 0);
        
        if (highCategories.length > 0) {
            plan.phases.push({
                phase: 2,
                name: 'High Priority Improvements',
                description: 'Enhance navigation and usability',
                categories: highCategories.map(([key, cat]) => ({
                    category: key,
                    name: cat.name,
                    actions: this.remediationStrategies[key] || []
                })),
                estimatedHours: highCategories.reduce((sum, [key, cat]) => 
                    sum + this._estimateCategoryEffort(cat), 0)
            });
        }

        // Phase 3: Medium/Low priority
        const otherCategories = Object.entries(categorized)
            .filter(([_, cat]) => 
                (cat.severity === this.severityLevels.MEDIUM || cat.severity === this.severityLevels.LOW) 
                && cat.issueCount > 0);
        
        if (otherCategories.length > 0) {
            plan.phases.push({
                phase: 3,
                name: 'Polish and Enhancement',
                description: 'Final accessibility improvements',
                categories: otherCategories.map(([key, cat]) => ({
                    category: key,
                    name: cat.name,
                    actions: this.remediationStrategies[key] || []
                })),
                estimatedHours: otherCategories.reduce((sum, [key, cat]) => 
                    sum + this._estimateCategoryEffort(cat), 0)
            });
        }

        plan.totalEstimatedHours = plan.phases.reduce((sum, phase) => sum + phase.estimatedHours, 0);
        return plan;
    }

    /**
     * Analyze failed elements by their xpath context
     */
    _analyzeFailedElements(auditResult) {
        const issues = this._extractAllIssues(auditResult);
        const featuresData = this._extractFeaturesData(auditResult);
        const elementAnalysis = {
            byPage: {},
            byType: {},
            byLocation: [],
            summary: {
                totalFailedElements: 0,
                affectedPages: new Set(),
                elementTypes: new Set()
            }
        };

        issues.forEach(issue => {
            if (issue.checks) {
                issue.checks.forEach(check => {
                    if (check.context) {
                        const elementInfo = this._parseElementContext(check.context, issue, featuresData);
                        
                        // Track by page
                        if (elementInfo.pageNumber) {
                            if (!elementAnalysis.byPage[elementInfo.pageNumber]) {
                                elementAnalysis.byPage[elementInfo.pageNumber] = [];
                            }
                            elementAnalysis.byPage[elementInfo.pageNumber].push(elementInfo);
                            elementAnalysis.summary.affectedPages.add(elementInfo.pageNumber);
                        }

                        // Track by element type
                        if (elementInfo.elementType) {
                            if (!elementAnalysis.byType[elementInfo.elementType]) {
                                elementAnalysis.byType[elementInfo.elementType] = [];
                            }
                            elementAnalysis.byType[elementInfo.elementType].push(elementInfo);
                            elementAnalysis.summary.elementTypes.add(elementInfo.elementType);
                        }

                        // Add to location list
                        elementAnalysis.byLocation.push(elementInfo);
                        elementAnalysis.summary.totalFailedElements++;
                    }
                });
            }
        });

        // Convert Sets to arrays for JSON serialization
        elementAnalysis.summary.affectedPages = Array.from(elementAnalysis.summary.affectedPages).sort((a, b) => a - b);
        elementAnalysis.summary.elementTypes = Array.from(elementAnalysis.summary.elementTypes).sort();

        return elementAnalysis;
    }

    /**
     * Parse element context xpath to extract meaningful information
     */
    _parseElementContext(context, issue, featuresData = null) {
        const elementInfo = {
            context: context,
            issueType: issue.description,
            severity: this._determineIssueCategory(issue),
            errorMessage: null,
            pageNumber: null,
            elementType: null,
            elementId: null,
            annotationType: null,
            annotationIndex: null,
            contentItemIndex: null,
            elementPath: [],
            coordinates: null,
            dimensions: null,
            properties: null,
            humanReadableLocation: null,
            detailedLocation: null
        };

        // Extract page number
        const pageMatch = context.match(/pages\[(\d+)\]/);
        if (pageMatch) {
            elementInfo.pageNumber = parseInt(pageMatch[1]) + 1; // Convert from 0-based to 1-based
        }

        // Extract element type and ID
        const elementMatch = context.match(/(\w+)\[(\d+)\]\((\d+)\s+\d+\s+obj\s+(\w+)\)/);
        if (elementMatch) {
            elementInfo.elementType = elementMatch[4]; // e.g., PDLinkAnnot, PDPage
            elementInfo.elementId = elementMatch[3]; // Object ID
        }

        // Extract annotation information
        if (context.includes('annots')) {
            const annotMatch = context.match(/annots\[(\d+)\].*?(\w+Annot)/);
            if (annotMatch) {
                elementInfo.annotationIndex = parseInt(annotMatch[1]) + 1; // Convert to 1-based
                elementInfo.annotationType = annotMatch[2].replace('Annot', ''); // e.g., Link, Widget
            }
        }

        // Extract content item index for content-based issues
        const contentMatch = context.match(/contentItem\[(\d+)\]/);
        if (contentMatch) {
            elementInfo.contentItemIndex = parseInt(contentMatch[1]) + 1; // Convert to 1-based
        }

        // Parse the full path for better context
        elementInfo.elementPath = this._parseElementPath(context);

        // Extract feature data if available
        if (featuresData && elementInfo.elementId) {
            const featureInfo = this._extractFeatureInfo(elementInfo.elementId, featuresData);
            if (featureInfo) {
                elementInfo.coordinates = featureInfo.coordinates;
                elementInfo.dimensions = featureInfo.dimensions;
                elementInfo.properties = featureInfo.properties;
            }
        }

        // Generate human-readable locations
        elementInfo.humanReadableLocation = this._generateHumanReadableLocation(elementInfo);
        elementInfo.detailedLocation = this._generateDetailedLocation(elementInfo);

        return elementInfo;
    }

    /**
     * Parse the element path from context for better understanding
     */
    _parseElementPath(context) {
        const pathElements = [];
        
        // Match various path components
        const patterns = [
            { pattern: /pages\[(\d+)\]/, name: 'page', index: true },
            { pattern: /annots\[(\d+)\]/, name: 'annotation', index: true },
            { pattern: /contentStream\[(\d+)\]/, name: 'content stream', index: true },
            { pattern: /contentItem\[(\d+)\]/, name: 'content item', index: true },
            { pattern: /content\[(\d+)\]/, name: 'content', index: true }
        ];

        patterns.forEach(({ pattern, name, index }) => {
            const match = context.match(pattern);
            if (match) {
                const elementIndex = index ? parseInt(match[1]) + 1 : null;
                pathElements.push({ 
                    type: name, 
                    index: elementIndex,
                    display: elementIndex ? `${name} ${elementIndex}` : name
                });
            }
        });

        return pathElements;
    }

    /**
     * Extract features data from audit result
     */
    _extractFeaturesData(auditResult) {
        if (auditResult.report && auditResult.report.jobs) {
            for (const job of auditResult.report.jobs) {
                if (job.featuresReport) {
                    // Parse annotations from the features data more carefully
                    return this._parseAnnotationsFromFeatures(job.featuresReport);
                }
            }
        }
        return null;
    }

    /**
     * Parse annotations from features data, handling veraPDF's duplicate key issue
     */
    _parseAnnotationsFromFeatures(featuresReport) {
        // If we already have the fixed annotationsMap from the audit service, use it
        if (featuresReport.annotations && featuresReport.annotations.annotationsMap) {
            return {
                ...featuresReport,
                annotationsMap: new Map(Object.entries(featuresReport.annotations.annotationsMap))
            };
        }
        
        // Fallback for old structure
        const annotationsMap = new Map();
        if (featuresReport.annotations && featuresReport.annotations.annotation) {
            const annotation = featuresReport.annotations.annotation;
            if (annotation.id) {
                annotationsMap.set(annotation.id, annotation);
            }
        }
        
        return {
            ...featuresReport,
            annotationsMap
        };
    }

    /**
     * Extract feature information for a specific element ID
     */
    _extractFeatureInfo(elementId, featuresData) {
        if (!featuresData) {
            return null;
        }

        const targetId = `annotIndir${elementId}`;
        
        // Try the annotations map first
        if (featuresData.annotationsMap && featuresData.annotationsMap.has(targetId)) {
            const annotation = featuresData.annotationsMap.get(targetId);
            return this._buildFeatureInfo(annotation);
        }
        
        // Fallback to direct annotation check (only works for the last annotation due to JSON key collision)
        if (featuresData.annotations && featuresData.annotations.annotation) {
            const annotation = featuresData.annotations.annotation;
            if (annotation.id === targetId) {
                return this._buildFeatureInfo(annotation);
            }
        }

        return null;
    }

    /**
     * Build feature info object from annotation data
     */
    _buildFeatureInfo(annotation) {
        if (!annotation || !annotation.rectangle) {
            return null;
        }

        return {
            coordinates: {
                x1: parseFloat(annotation.rectangle.llx),
                y1: parseFloat(annotation.rectangle.lly),
                x2: parseFloat(annotation.rectangle.urx),
                y2: parseFloat(annotation.rectangle.ury)
            },
            dimensions: {
                width: parseFloat(annotation.width || 0),
                height: Math.abs(parseFloat(annotation.height || 0))
            },
            properties: {
                subType: annotation.subType,
                hidden: annotation.hidden === 'true',
                invisible: annotation.invisible === 'true',
                print: annotation.print === 'true',
                readOnly: annotation.readOnly === 'true'
            }
        };
    }

    /**
     * Generate human-readable description of element location
     */
    _generateHumanReadableLocation(elementInfo) {
        let location = [];

        if (elementInfo.pageNumber) {
            location.push(`Page ${elementInfo.pageNumber}`);
        }

        if (elementInfo.annotationType && elementInfo.annotationIndex) {
            location.push(`${elementInfo.annotationType} annotation #${elementInfo.annotationIndex}`);
        } else if (elementInfo.annotationType) {
            location.push(`${elementInfo.annotationType} annotation`);
        } else if (elementInfo.elementType) {
            // Clean up element type names
            let cleanType = elementInfo.elementType
                .replace('PD', '')
                .replace(/([A-Z])/g, ' $1')
                .trim()
                .toLowerCase();
            location.push(cleanType);
        }

        if (elementInfo.contentItemIndex) {
            location.push(`content item #${elementInfo.contentItemIndex}`);
        }

        // Add coordinate information if available
        if (elementInfo.coordinates) {
            const x = Math.round(elementInfo.coordinates.x1);
            const y = Math.round(elementInfo.coordinates.y1);
            location.push(`at (${x},${y})`);
        }

        return location.length > 0 ? location.join(', ') : 'Unknown location';
    }

    /**
     * Generate detailed location information for developers
     */
    _generateDetailedLocation(elementInfo) {
        let details = [];

        if (elementInfo.pageNumber) {
            details.push(`Page ${elementInfo.pageNumber}`);
        }

        // Add coordinate information if available
        if (elementInfo.coordinates) {
            const { x1, y1, x2, y2 } = elementInfo.coordinates;
            details.push(`Coordinates: (${Math.round(x1)},${Math.round(y1)}) to (${Math.round(x2)},${Math.round(y2)})`);
        }

        // Add dimensions if available
        if (elementInfo.dimensions) {
            const { width, height } = elementInfo.dimensions;
            details.push(`Size: ${Math.round(width)}×${Math.round(height)}px`);
        }

        // Add path information
        if (elementInfo.elementPath.length > 0) {
            const pathDisplay = elementInfo.elementPath.map(p => p.display).join(' → ');
            details.push(`Path: ${pathDisplay}`);
        }

        if (elementInfo.elementId) {
            details.push(`PDF Object ID: ${elementInfo.elementId}`);
        }

        // Add element properties if available
        if (elementInfo.properties) {
            const props = [];
            if (elementInfo.properties.hidden) props.push('hidden');
            if (elementInfo.properties.invisible) props.push('invisible');
            if (!elementInfo.properties.print) props.push('non-printable');
            if (elementInfo.properties.readOnly) props.push('read-only');
            if (props.length > 0) {
                details.push(`Properties: ${props.join(', ')}`);
            }
        }

        // Add suggestions for finding the element
        const suggestions = this._generateLocationSuggestions(elementInfo);
        if (suggestions.length > 0) {
            details.push(`How to find: ${suggestions.join(', ')}`);
        }

        return details.join(' | ');
    }

    /**
     * Generate suggestions for how to locate the problematic element
     */
    _generateLocationSuggestions(elementInfo) {
        const suggestions = [];

        if (elementInfo.annotationType && elementInfo.annotationIndex) {
            suggestions.push(`Look for the ${elementInfo.annotationIndex}${this._getOrdinalSuffix(elementInfo.annotationIndex)} ${elementInfo.annotationType.toLowerCase()} link on page ${elementInfo.pageNumber}`);
        }

        if (elementInfo.contentItemIndex) {
            suggestions.push(`Check content item ${elementInfo.contentItemIndex} on page ${elementInfo.pageNumber}`);
        }

        if (elementInfo.issueType.toLowerCase().includes('mark')) {
            suggestions.push('Use PDF accessibility checker to view document structure');
        }

        if (elementInfo.issueType.toLowerCase().includes('alt') || elementInfo.issueType.toLowerCase().includes('contents')) {
            suggestions.push('Use screen reader or accessibility inspector to identify unlabeled elements');
        }

        return suggestions;
    }

    /**
     * Get ordinal suffix for numbers (1st, 2nd, 3rd, etc.)
     */
    _getOrdinalSuffix(num) {
        const j = num % 10;
        const k = num % 100;
        if (j === 1 && k !== 11) return 'st';
        if (j === 2 && k !== 12) return 'nd';
        if (j === 3 && k !== 13) return 'rd';
        return 'th';
    }

    /**
     * Generate tool suggestions for better element identification
     */
    _generateToolSuggestions(auditResult) {
        const issues = this._extractAllIssues(auditResult);
        const suggestions = {
            veraPDFExtensions: [],
            thirdPartyTools: [],
            manualInspection: []
        };

        // Check what kinds of issues we have
        const hasAnnotations = issues.some(issue => 
            issue.description.toLowerCase().includes('annotation') ||
            issue.description.toLowerCase().includes('link')
        );

        const hasContentIssues = issues.some(issue =>
            issue.description.toLowerCase().includes('content') ||
            issue.description.toLowerCase().includes('marked')
        );

        const hasMetadataIssues = issues.some(issue =>
            issue.description.toLowerCase().includes('metadata') ||
            issue.description.toLowerCase().includes('title')
        );

        // veraPDF feature extraction suggestions
        if (hasAnnotations) {
            suggestions.veraPDFExtensions.push({
                command: 'verapdf --extract annotations yourfile.pdf --format json',
                description: 'Extract all annotation details to see link text, positions, and properties'
            });
        }

        if (hasContentIssues) {
            suggestions.veraPDFExtensions.push({
                command: 'verapdf --extract page yourfile.pdf --format json',
                description: 'Extract page structure and content organization details'
            });
        }

        if (hasMetadataIssues) {
            suggestions.veraPDFExtensions.push({
                command: 'verapdf --extract metadata yourfile.pdf --format json',
                description: 'Extract document metadata and properties'
            });
        }

        // Third-party tool suggestions
        if (hasAnnotations || hasContentIssues) {
            suggestions.thirdPartyTools.push({
                tool: 'Adobe Acrobat Pro',
                action: 'Use Accessibility Checker and Reading Order panel to visually identify problematic elements'
            });

            suggestions.thirdPartyTools.push({
                tool: 'NVDA or JAWS screen reader',
                action: 'Navigate through the document to identify unlabeled or improperly structured elements'
            });
        }

        suggestions.thirdPartyTools.push({
            tool: 'PAC (PDF Accessibility Checker)',
            action: 'Free tool that provides visual representation of PDF structure and accessibility issues'
        });

        // Manual inspection suggestions
        suggestions.manualInspection.push({
            method: 'Object ID lookup',
            description: 'Use PDF debugging tools to locate objects by their ID numbers from the report'
        });

        if (hasAnnotations) {
            suggestions.manualInspection.push({
                method: 'Link counting',
                description: 'Manually count links on each page to identify the specific problematic link by index number'
            });
        }

        return suggestions;
    }

    /**
     * Helper methods
     */
    _extractAllIssues(auditResult) {
        const issues = [];
        
        if (auditResult.report && auditResult.report.jobs) {
            auditResult.report.jobs.forEach(job => {
                if (job.validationResult && job.validationResult[0] && job.validationResult[0].details) {
                    const details = job.validationResult[0].details;
                    if (details.ruleSummaries) {
                        details.ruleSummaries.forEach(rule => {
                            if (rule.status === 'failed') {
                                issues.push(rule);
                            }
                        });
                    }
                }
            });
        }
        
        return issues;
    }

    _determineOverallSeverity(categorized) {
        const severityOrder = { critical: 4, high: 3, medium: 2, low: 1 };
        let maxSeverity = 0;
        
        Object.values(categorized).forEach(category => {
            if (category.issueCount > 0) {
                maxSeverity = Math.max(maxSeverity, severityOrder[category.severity] || 0);
            }
        });
        
        return Object.keys(severityOrder).find(key => severityOrder[key] === maxSeverity) || 'low';
    }

    _getTopProblemAreas(categorized, limit = 3) {
        return Object.entries(categorized)
            .filter(([_, cat]) => cat.issueCount > 0)
            .sort((a, b) => b[1].issueCount - a[1].issueCount)
            .slice(0, limit)
            .map(([key, cat]) => ({
                category: key,
                name: cat.name,
                issueCount: cat.issueCount
            }));
    }

    _calculateImpact(category) {
        // Impact based on severity and number of issues
        const severityMultiplier = { critical: 10, high: 7, medium: 4, low: 2 };
        return category.issueCount * (severityMultiplier[category.severity] || 1);
    }

    _estimateCategoryEffort(category) {
        // Rough effort estimation in hours
        const baseEffort = { critical: 2, high: 1.5, medium: 1, low: 0.5 };
        return Math.ceil(category.issueCount * (baseEffort[category.severity] || 1));
    }

    _estimateRemediationEffort(auditResult) {
        const categorized = this._categorizeIssues(auditResult);
        const totalHours = Object.values(categorized)
            .reduce((sum, cat) => sum + this._estimateCategoryEffort(cat), 0);
        
        return {
            totalHours,
            complexity: totalHours < 5 ? 'Simple' : totalHours < 20 ? 'Moderate' : 'Complex',
            timeframe: totalHours < 5 ? '1-2 days' : totalHours < 20 ? '1-2 weeks' : '2+ weeks'
        };
    }
}

// CLI Interface
async function main() {
    const args = process.argv.slice(2);
    
    if (args.length === 0) {
        console.log(`
Usage: node pdf-accessibility-summarizer.js <audit-result-file> [options]

Options:
  --output <path>       Output file path for summary
  --format <format>     Output format: json, text (default: json)

Examples:
  node pdf-accessibility-summarizer.js audit-result.json
  node pdf-accessibility-summarizer.js audit-result.json --output summary.json
`);
        process.exit(1);
    }

    try {
        const inputFile = args[0];
        const outputIndex = args.indexOf('--output');
        const outputPath = outputIndex !== -1 ? args[outputIndex + 1] : null;
        const formatIndex = args.indexOf('--format');
        const format = formatIndex !== -1 ? args[formatIndex + 1] : 'json';

        // Read audit result
        const auditResultContent = await fs.readFile(inputFile, 'utf8');
        const auditResult = JSON.parse(auditResultContent);

        // Generate summary
        const summarizer = new AccessibilitySummarizer();
        const summary = summarizer.summarizeAccessibility(auditResult);

        // Output results
        if (format === 'text') {
            const textOutput = generateTextSummary(summary);
            if (outputPath) {
                await fs.writeFile(outputPath, textOutput);
                console.log(`Summary saved to: ${outputPath}`);
            } else {
                console.log(textOutput);
            }
        } else {
            const jsonOutput = JSON.stringify(summary, null, 2);
            if (outputPath) {
                await fs.writeFile(outputPath, jsonOutput);
                console.log(`Summary saved to: ${outputPath}`);
            } else {
                console.log(jsonOutput);
            }
        }

    } catch (error) {
        console.error(`Error: ${error.message}`);
        process.exit(1);
    }
}

function generateTextSummary(summary) {
    let text = `
PDF ACCESSIBILITY SUMMARY
========================

OVERVIEW:
- Total Issues: ${summary.overview.totalIssues}
- Critical Issues: ${summary.overview.criticalIssues}
- Compliance Status: ${summary.overview.complianceStatus}
- Overall Severity: ${summary.overview.overallSeverity.toUpperCase()}
- Estimated Complexity: ${summary.overview.estimatedComplexity}

TOP PROBLEM AREAS:
`;
    
    summary.topProblemAreas.forEach((area, index) => {
        text += `${index + 1}. ${area.name}: ${area.issueCount} issues\n`;
    });

    text += `\nFAILED ELEMENTS SUMMARY:\n`;
    text += `- Total Failed Elements: ${summary.failedElements.summary.totalFailedElements}\n`;
    text += `- Affected Pages: ${summary.failedElements.summary.affectedPages.join(', ')}\n`;
    text += `- Element Types: ${summary.failedElements.summary.elementTypes.join(', ')}\n\n`;

    text += `FAILED ELEMENTS BY PAGE:\n`;
    Object.keys(summary.failedElements.byPage).sort((a, b) => parseInt(a) - parseInt(b)).forEach(pageNum => {
        const pageElements = summary.failedElements.byPage[pageNum];
        text += `\nPage ${pageNum} (${pageElements.length} issues):\n`;
        
        // Group similar issues to reduce repetition
        const groupedElements = {};
        pageElements.forEach(element => {
            const key = `${element.issueType}__${element.annotationType || element.elementType}`;
            if (!groupedElements[key]) {
                groupedElements[key] = {
                    issueType: element.issueType,
                    type: element.annotationType || element.elementType,
                    elements: []
                };
            }
            groupedElements[key].elements.push(element);
        });

        Object.values(groupedElements).forEach((group, groupIndex) => {
            if (group.elements.length === 1) {
                const element = group.elements[0];
                text += `  ${groupIndex + 1}. ${element.humanReadableLocation}\n`;
                text += `     Issue: ${element.issueType}\n`;
                if (element.detailedLocation) {
                    text += `     Details: ${element.detailedLocation}\n`;
                }
            } else {
                // Multiple similar elements - show summary
                text += `  ${groupIndex + 1}. ${group.elements.length} ${group.type || 'elements'} with same issue:\n`;
                text += `     Issue: ${group.issueType}\n`;
                text += `     Locations: `;
                if (group.elements[0].annotationType && group.elements[0].annotationIndex) {
                    const indices = group.elements.map(e => `#${e.annotationIndex}`).join(', ');
                    text += `${group.type} annotations ${indices}\n`;
                } else {
                    text += `${group.elements.length} content items\n`;
                }
                if (group.elements[0].detailedLocation) {
                    text += `     How to find: ${group.elements[0].detailedLocation.split('How to find: ')[1] || 'Check accessibility tools'}\n`;
                }
            }
        });
    });

    text += `\n\nTOOLS FOR DETAILED ANALYSIS:\n`;
    
    if (summary.toolSuggestions.veraPDFExtensions.length > 0) {
        text += `\nveraPDF Feature Extraction:\n`;
        summary.toolSuggestions.veraPDFExtensions.forEach((suggestion, index) => {
            text += `  ${index + 1}. ${suggestion.command}\n`;
            text += `     ${suggestion.description}\n`;
        });
    }

    if (summary.toolSuggestions.thirdPartyTools.length > 0) {
        text += `\nRecommended Tools:\n`;
        summary.toolSuggestions.thirdPartyTools.forEach((suggestion, index) => {
            text += `  ${index + 1}. ${suggestion.tool}: ${suggestion.action}\n`;
        });
    }

    return text;
}

export default AccessibilitySummarizer;

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
    main();
}