const TIMEOUT_MS = 12000;

function buildFallbackResponse(prompt, scope = 'all') {
    const cleanPrompt = (prompt || '').trim();
    if (scope === 'project') {
        const queryNote = cleanPrompt ? ` for "${cleanPrompt}"` : '';
        return `Project summary fallback${queryNote}: Check your Joined Groups, Created Groups, and Next Meeting cards on the dashboard for your saved groups and scheduled sessions.`;
    }
    const topicPart = cleanPrompt ? ` for "${cleanPrompt}"` : '';
    return `Study suggestion${topicPart}: Break material into 25-minute focus blocks, summarize key concepts in your own words at the end of each session, and test yourself with practice questions before the next group meeting.`;
}

function stripMarkdownNoise(text) {
    return text
        .replace(/```[\s\S]*?```/g, '')
        .replace(/\*\*|__|###+|`/g, '')
        .replace(/\$([^$]+)\$/g, '$1')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function buildStudyPrompt(prompt, options = {}) {
    const scope = options.scope === 'project' ? 'project' : 'all';
    const plainTextRule =
        'Reply in clean plain text only. Do not use Markdown headings (###), bold/italic asterisks (** or *), backticks, or LaTeX ($...$). Keep it concise and easy to read in a small card.';

    if (scope === 'project') {
        const contextText = (options.projectContext || 'No groups or meetings found for this user.').trim();
        return [
            'You are a study group assistant answering strictly from the user\'s own StudyGroups data below.',
            'Only mention groups, meetings, locations, or times that appear in the data. If something is not listed, state clearly that it is not in their saved groups or meetings.',
            plainTextRule,
            'User StudyGroups data:',
            contextText,
            `User question: ${prompt}`
        ].join('\n');
    }

    return [
        'You are a concise study group assistant. Give practical study tips, session ideas, or topic breakdowns.',
        plainTextRule,
        `Topic or prompt: ${prompt}`
    ].join('\n');
}

const ModelService = {
    async generateResponse(prompt, optionsOrTimeout = TIMEOUT_MS) {
        const options =
            typeof optionsOrTimeout === 'number'
                ? { timeoutMs: optionsOrTimeout, scope: 'all' }
                : (optionsOrTimeout || {});
        const timeoutMs = options.timeoutMs || TIMEOUT_MS;
        const scope = options.scope === 'project' ? 'project' : 'all';

        const geminiKey = process.env.GEMINI_API_KEY;
        const openaiKey = process.env.OPENAI_API_KEY;
        const rawModel = (process.env.MODEL_NAME || 'gemini-3.5-flash-lite').trim();
        const geminiModel = rawModel.replace(/^models\//, '');

        if (!geminiKey && !openaiKey) {
            return buildFallbackResponse(prompt, scope);
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

        try {
            if (geminiKey) {
                const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
                const response = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{
                            parts: [{
                                text: buildStudyPrompt(prompt, options)
                            }]
                        }]
                    }),
                    signal: controller.signal
                });

                if (!response.ok) {
                    const errBody = await response.text().catch(() => '');
                    throw new Error(`Gemini API error: ${response.status} ${errBody.slice(0, 200)}`);
                }

                const data = await response.json();
                const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
                const text = rawText ? stripMarkdownNoise(rawText) : '';
                if (!text) {
                    throw new Error('Empty response from Gemini');
                }
                return text;
            }

            const response = await fetch('https://api.openai.com/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${openaiKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: 'gpt-4o-mini',
                    messages: [{
                        role: 'user',
                        content: buildStudyPrompt(prompt, options)
                    }]
                }),
                signal: controller.signal
            });

            if (!response.ok) {
                const errBody = await response.text().catch(() => '');
                throw new Error(`OpenAI API error: ${response.status} ${errBody.slice(0, 200)}`);
            }

            const data = await response.json();
            const rawText = data?.choices?.[0]?.message?.content?.trim();
            const text = rawText ? stripMarkdownNoise(rawText) : '';
            if (!text) {
                throw new Error('Empty response from OpenAI');
            }
            return text;
        } catch (error) {
            console.error('ModelService error:', error.message || error);
            return buildFallbackResponse(prompt, scope);
        } finally {
            clearTimeout(timeoutId);
        }
    },

    async generateStudyPlan(topicDescription, timeoutMs = TIMEOUT_MS) {
        const text = await this.generateResponse(`Generate a 3-week study plan for: ${topicDescription}`, {
            timeoutMs,
            scope: 'all'
        });
        const hasKey = Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY);
        if (!hasKey) {
            return {
                fallback: true,
                message: 'AI study plan generator is currently unavailable. Please create a manual plan.',
                plan: [text]
            };
        }
        return {
            fallback: false,
            plan: text
        };
    }
};

module.exports = ModelService;