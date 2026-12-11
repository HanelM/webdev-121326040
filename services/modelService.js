const TIMEOUT_MS = 5000;

function buildFallbackResponse(prompt) {
    const cleanPrompt = (prompt || '').trim();
    const topicPart = cleanPrompt ? ` for "${cleanPrompt}"` : '';
    return `Study suggestion${topicPart}: Break material into 25-minute focus blocks, summarize key concepts in your own words at the end of each session, and test yourself with practice questions before the next group meeting.`;
}

const ModelService = {
    async generateResponse(prompt, timeoutMs = TIMEOUT_MS) {
        const geminiKey = process.env.GEMINI_API_KEY;
        const openaiKey = process.env.OPENAI_API_KEY;

        if (!geminiKey && !openaiKey) {
            return buildFallbackResponse(prompt);
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

        try {
            if (geminiKey) {
                const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`;
                const response = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{
                            parts: [{
                                text: `You are a concise study group assistant. Give practical study tips, session ideas, or topic breakdowns for: ${prompt}`
                            }]
                        }]
                    }),
                    signal: controller.signal
                });

                if (!response.ok) {
                    throw new Error(`Gemini API error: ${response.status}`);
                }

                const data = await response.json();
                const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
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
                        content: `You are a concise study group assistant. Give practical study tips, session ideas, or topic breakdowns for: ${prompt}`
                    }]
                }),
                signal: controller.signal
            });

            if (!response.ok) {
                throw new Error(`OpenAI API error: ${response.status}`);
            }

            const data = await response.json();
            const text = data?.choices?.[0]?.message?.content?.trim();
            if (!text) {
                throw new Error('Empty response from OpenAI');
            }
            return text;
        } catch (error) {
            return buildFallbackResponse(prompt);
        } finally {
            clearTimeout(timeoutId);
        }
    },

    async generateStudyPlan(topicDescription, timeoutMs = TIMEOUT_MS) {
        const text = await this.generateResponse(`Generate a 3-week study plan for: ${topicDescription}`, timeoutMs);
        const hasKey = Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY);
        if (!hasKey) {
            return {
                fallback: true,
                message: "AI study plan generator is currently unavailable. Please create a manual plan.",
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