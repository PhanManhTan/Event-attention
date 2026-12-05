# AWS Community Day Ho Chi Minh City — post

Event check-in, done right. 🇻🇳

For AWS Community Day HCMC today, I built an event QR check-in app and put it on an EC2 instance.

Guests register with name + email, get a personal QR that rotates every 15 seconds (HMAC-signed, so a screenshot is dead seconds later), and staff scan it at the door — one tap, no double counts, live charts of who's in.

Stack: Node.js + Express on EC2, JSON store on an EBS volume, Docker Compose for the run, GitHub Actions for CI. Clean split: backend / frontend / infra / docs.

Scan, check in, enjoy the sessions. Full architecture in the repo.

#AWS #AWSCommunityDay #HoChiMinh #EC2 #NodeJS #DevOps

---

*Attach media: the architecture diagram (docs/ARCHITECTURE.md folder map or your own screenshot).*
