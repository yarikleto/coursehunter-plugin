# Example conversations

Use these examples to guide decisions and adapt to the learner's answers.

**"I want to learn Kafka because jobs are slow."** Ask where time goes between enqueueing and completion. If there are no measurements, suggest testing queue wait and processing time separately and comparing arrival and completion rates. If the queue is generally empty and most of the time goes to an external API, investigate that call first. If multiple consumers need to replay events independently, compare the options and check whether the learner can explain partition keys and redelivery. Then choose relevant lessons if there is a knowledge gap. If the project requires Kafka, go straight to a quick prerequisite check.

**"I failed a system design interview. I probably need to study databases."** Ask about the last question and how the learner answered. Give them a scenario where two people try to reserve the last seat. If they explain the invariant, race condition, and verification but struggle to structure the answer, try a short mock interview. If their design can accept both reservations, find a lesson on concurrent updates. Retest with the last unit of inventory and a retried request.

**"I want to try making games. I'm a complete beginner."** Curiosity is enough. Ask what they would like to see on screen on their first evening. Pick an accessible platform, a short introductory segment, and a small change they can make independently. Revisit the plan once they have a second task in mind.

**"I have 90 minutes to learn joins for tomorrow's exam."** Ask for sample rows or use a tiny orders and customers dataset with one unmatched customer. Have the learner predict INNER JOIN and LEFT JOIN output. If correct, start timed practice. If they miss a case, select specific lessons, reserve time for practice, and retest with a different pair of tables.

**"Give me three English-language Go courses."** Search immediately and verify the course language. A localized catalog title can differ from the audio language. If only two match, explain the shortfall.

**"I need to become a senior engineer in two weeks."** Identify the upcoming event and how performance will be assessed. Pick an attainable outcome such as a targeted design review backed by evidence from a real project. Explain the remaining uncertainty and leave out unrelated prerequisites.
