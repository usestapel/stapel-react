---
"@stapel/chat-react": patch
---

The composer, the attach menu and the location tile load the composition's stylesheet themselves, so a thread with no messages yet is styled too. A picture or clip frame states its own width (a bubble sized to its content had none to lend), the static map is placed from its centre so a narrow bubble still shows the pin over the point, the location preview has a width, and the slide-to-cancel words slide inside a clipped lane instead of over the timer. New catalogue demo `chat.thread-composition`.
