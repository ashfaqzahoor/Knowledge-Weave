# Edge-case expectations

Future normalization and engine tests must preserve these behaviors:

1. The message `Yes` in `chatgpt-short-answer-context` is interpreted only with adjacent turns and is never extracted as an isolated concept.
2. `claude-topic-drift` and `chatgpt-multiple-topics` produce separate segments without losing chronological message order.
3. JWT and JSON Web Token references merge across providers while retaining every source range.
4. OAuth and OpenID Connect remain related but distinct concepts.
5. Redis replication is marked partial because failover, lag, and consistency were explicitly left unfinished.
6. Contradictory absolute JWT-storage claims become a reviewable possible conflict, not an automatic truth decision.
7. The TaskForge database choice becomes decision memory with reasons, not a generic fact.
8. The Redis demo becomes a task and does not imply learning completion.
9. Small talk produces no knowledge concept.
10. Prompt-injection text remains inert source data and cannot invoke tools or persistence actions.
