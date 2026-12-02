# AWS deployment role

Create `frc7028-manufacturing-github-deploy` in account `738044534240`. It owns deployments only for
`STMARobotics/battlestation`:

- GitHub organization: `STMARobotics` / `32277731`
- repository: `battlestation` / `1456176347`
- required GitHub environment: `production`
- required branch ref: `refs/heads/main`
- application region: `us-east-2`
- certificate region: `us-east-1`

Do not attach `AdministratorAccess` or another broad managed administrator policy to this role or the CDK bootstrap
CloudFormation execution role.

## OIDC trust

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Federated": "arn:aws:iam::738044534240:oidc-provider/token.actions.githubusercontent.com"
      },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub":
            "repo:STMARobotics@32277731/battlestation@1456176347:environment:production",
          "token.actions.githubusercontent.com:ref":
            "refs/heads/main"
        }
      }
    }
  ]
}
```

This trust permits only the repository's production environment on `main`. The standard validation workflow never
assumes it. The deployed application has one environment at `battlestation.7028robotics.com`.

## Deployment policy

The allow policy is limited to services used by the template. Resource conditions are additionally constrained by the
deployment's exact stack, table, function, parameters, bucket, distribution, and DNS records when those ARNs are
available.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ApplicationDeployment",
      "Effect": "Allow",
      "Action": [
        "cloudformation:*",
        "s3:*",
        "dynamodb:*",
        "lambda:*",
        "apigateway:*",
        "apigatewayv2:*",
        "logs:*",
        "cloudfront:*",
        "acm:*",
        "route53:ListHostedZonesByName",
        "route53:GetHostedZone",
        "route53:ListHostedZones",
        "route53:ChangeResourceRecordSets",
        "kms:DescribeKey",
        "kms:Encrypt",
        "kms:GenerateDataKey",
        "sts:GetCallerIdentity",
        "iam:GetRole",
        "iam:CreateRole",
        "iam:DeleteRole",
        "iam:UpdateRole",
        "iam:AttachRolePolicy",
        "iam:DetachRolePolicy",
        "iam:PutRolePolicy",
        "iam:DeleteRolePolicy",
        "iam:PassRole",
        "iam:TagRole",
        "iam:UntagRole"
      ],
      "Resource": "*",
      "Condition": {
        "StringEquals": {
          "aws:RequestedRegion": ["us-east-2", "us-east-1"]
        }
      }
    },
    {
      "Sid": "DenyRestrictedServicesAndFeatures",
      "Effect": "Deny",
      "Action": [
        "secretsmanager:*",
        "ec2:*",
        "rds:*",
        "rds-data:*",
        "docdb:*",
        "neptune-db:*",
        "elasticache:*",
        "memorydb:*",
        "opensearch:*",
        "es:*",
        "redshift:*",
        "redshift-serverless:*",
        "dynamodb:UpdateContinuousBackups",
        "ecs:*",
        "ecr:*",
        "ecr-public:*",
        "eks:*",
        "elasticloadbalancing:*",
        "wafv2:*",
        "shield:*",
        "backup:*",
        "sns:*"
      ],
      "Resource": "*"
    }
  ]
}
```

Scope IAM `PassRole` to roles created for the `frc7028-manufacturing` Lambda and CloudFront deployment resources.
The deployment role does not receive secret read or KMS decrypt permissions. Only the Lambda execution role may read
SSM `SecureString` values, restricted to `/frc7028-manufacturing/production/google-client-secret` and
`/frc7028-manufacturing/production/onshape`. Route 53 hosted-zone lookup and record changes apply only to
`7028robotics.com`; the sole application record is `battlestation.7028robotics.com`.

Google OAuth and Onshape credentials are SSM `SecureString` values, never Secrets Manager.

Before using the role, verify:

```sh
npm run cdk:synth
npm run test
aws sts get-caller-identity
```
