# Cost and operations

The default is the low-criticality template:

- DynamoDB on-demand; one table with TTL;
- one ARM64 Lambda and API Gateway HTTP API;
- private S3 frontend assets and CloudFront;
- seven-day Lambda logs;
- no PITR, AWS Backup, retained log groups, alarms, SNS, WAF, VPC, NAT, load balancer, database, or container.

Expected ongoing storage includes current workspace chunks, immutable published revisions, and unpublished chunks left
after a failed or stale save. Orphan cleanup is intentionally omitted because retaining those records is low risk and
prevents cleanup failures from blocking correctness. DynamoDB reads/writes and table storage are therefore the primary
application cost drivers.

Before enabling PITR, alarms, backups, long retention, WAF, or other paid durability/monitoring services, obtain explicit
cost approval and record the decision in [decisions](decisions.md).
