import {
  CreateTableCommand,
  DynamoDBClient,
  ResourceInUseException,
  UpdateTimeToLiveCommand,
} from "@aws-sdk/client-dynamodb";

const endpoint = process.env.DYNAMODB_ENDPOINT ?? "http://127.0.0.1:8765";
const tableName = process.env.TABLE_NAME ?? "frc7028-manufacturing-local";
const client = new DynamoDBClient({
  region: process.env.AWS_REGION ?? "us-east-2",
  endpoint,
  credentials: { accessKeyId: "local", secretAccessKey: "local" },
});

try {
  await client.send(
    new CreateTableCommand({
      TableName: tableName,
      BillingMode: "PAY_PER_REQUEST",
      AttributeDefinitions: [
        { AttributeName: "pk", AttributeType: "S" },
        { AttributeName: "sk", AttributeType: "S" },
      ],
      KeySchema: [
        { AttributeName: "pk", KeyType: "HASH" },
        { AttributeName: "sk", KeyType: "RANGE" },
      ],
    }),
  );
  console.log(`Created ${tableName}.`);
} catch (error) {
  if (error instanceof ResourceInUseException) {
    console.log(`${tableName} already exists.`);
  } else {
    throw error;
  }

  await client.send(
    new UpdateTimeToLiveCommand({
      TableName: tableName,
      TimeToLiveSpecification: { AttributeName: "ttl", Enabled: true },
    }),
  );
}
