const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");

dotenv.config();
// Load .env variables

const Stripe = require("stripe");
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

const app = express();
const port = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());

// MongoDB connection URI
const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.qjseg5b.mongodb.net/ems?retryWrites=true&w=majority&appName=Cluster0`;

const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    },
});

async function run() {
    try {
        await client.connect();

        const db = client.db("root"); // Make sure your DB is named 'root'
        const userCollection = db.collection("users");
        const workCollection = db.collection("work");
        const paymentCollection = db.collection("payments");

        // --- USERS ---

        // POST: Add a new user
        app.post("/users", async (req, res) => {
            const user = req.body;
            const result = await userCollection.insertOne(user);
            res.send(result);
        });

        // PUT: Update user by ID (role, salary, isFired, etc.)
        app.put("/users/:id", async (req, res) => {
            const { id } = req.params;
            const updateData = req.body;

            try {
                const result = await userCollection.updateOne(
                    { _id: new ObjectId(id) },
                    { $set: updateData }
                );

                if (result.matchedCount === 0) {
                    return res.status(404).send({ message: "User not found" });
                }

                res.send({ message: "User updated successfully" });
            } catch (error) {
                console.error("Failed to update user:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });

        // GET: All users or only verified users
        app.get("/users", async (req, res) => {
            try {
                const isVerifiedQuery = req.query.isVerified;
                const query = {};

                if (isVerifiedQuery === "true") {
                    query.isVerified = true;
                }

                const users = await userCollection.find(query).toArray();
                res.send(users);
            } catch (error) {
                console.error("Failed to fetch users:", error);
                res.status(500).send({ message: "Failed to fetch users" });
            }
        });

        // PATCH: Toggle employee verification status
        app.patch("/users/verify/:id", async (req, res) => {
            const { id } = req.params;
            const { isVerified } = req.body;

            try {
                const result = await userCollection.updateOne(
                    { _id: new ObjectId(id) },
                    { $set: { isVerified: !!isVerified } }
                );
                res.send(result);
            } catch (err) {
                console.error("Error updating verification:", err);
                res.status(500).send({ message: "Failed to update verification" });
            }
        });

        // --- WORK ENTRIES ---

        // POST: Add work entry
        app.post("/work-entries", async (req, res) => {
            const newEntry = req.body;
            const result = await workCollection.insertOne(newEntry);
            res.send(result);
        });

        // GET: Get work entries (all, by email, and/or by month)
        app.get("/work-entries", async (req, res) => {
            const { email, month } = req.query;
            const query = {};

            if (email) query.email = email;
            if (month) {
                query.date = { $regex: `^${month}` }; // e.g., '2025-07'
            }

            try {
                const entries = await workCollection.find(query).toArray();
                res.send(entries);
            } catch (error) {
                console.error("Error fetching work entries:", error);
                res.status(500).send({ message: "Server error" });
            }
        });

        // PUT: Update a work entry by ID
        app.put("/work-entries/:id", async (req, res) => {
            const { id } = req.params;
            const updatedEntry = req.body;

            try {
                const result = await workCollection.updateOne(
                    { _id: new ObjectId(id) },
                    { $set: updatedEntry }
                );
                res.send(result);
            } catch (error) {
                console.error("Error updating work entry:", error);
                res.status(500).send({ message: "Failed to update entry" });
            }
        });

        // DELETE: Delete a work entry by ID
        app.delete("/work-entries/:id", async (req, res) => {
            const { id } = req.params;

            try {
                const result = await workCollection.deleteOne({ _id: new ObjectId(id) });
                res.send(result);
            } catch (error) {
                console.error("Error deleting work entry:", error);
                res.status(500).send({ message: "Failed to delete entry" });
            }
        });

        // --- PAYMENTS ---

        // POST: Add a payment request (used by HR or employee)
        app.post("/payments", async (req, res) => {
            try {
                const payment = req.body;
                payment.status = "pending";
                payment.paymentDate = null;

                if (!payment.amount || isNaN(payment.amount)) {
                    return res.status(400).send({ message: "Amount must be a valid number" });
                }
                payment.amount = parseFloat(payment.amount);

                const result = await paymentCollection.insertOne(payment);
                res.send(result);
            } catch (err) {
                console.error("Payment insert failed:", err);
                res.status(500).send({ message: "Failed to add payment" });
            }
        });

           app.get("/payments/:id", async (req, res) => {
            try {
                const id = req.params.id;
                const payment = await paymentCollection.findOne({ _id: new ObjectId(id) });

                if (!payment) {
                    return res.status(404).send({ message: "Payment not found" });
                }

                // Optional: Attach employee name
                if (payment.employeeId) {
                    const user = await userCollection.findOne({ _id: new ObjectId(payment.employeeId) });
                    if (user) {
                        payment.employeeName = user.name;
                    }
                }

                res.send(payment);
            } catch (err) {
                console.error("Error fetching payment by ID:", err);
                res.status(500).send({ message: "Server error" });
            }
        });

        // GET: Employee's paid payments with pagination (for employee payment history)
        app.get("/payments/user", async (req, res) => {
            try {
                const email = req.query.email;
                const page = parseInt(req.query.page) || 1;
                const limit = parseInt(req.query.limit) || 5;
                const skip = (page - 1) * limit;

                if (!email) {
                    return res.status(400).send({ message: "Email is required" });
                }

                const query = { email, status: "paid" };

                const total = await paymentCollection.countDocuments(query);
                const payments = await paymentCollection
                    .find(query)
                    .sort({ paymentDate: -1 }) // Latest first
                    .skip(skip)
                    .limit(limit)
                    .toArray();

                res.send({ total, payments });
            } catch (err) {
                console.error("Failed to fetch payments:", err);
                res.status(500).send({ message: "Server error" });
            }
        });

        // GET: All payment requests with employee name (for admin payroll page)
        app.get("/payments", async (req, res) => {
            try {
                const payments = await paymentCollection.find().toArray();

                // Collect unique employeeIds
                const userIds = [...new Set(payments.map(p => p.employeeId).filter(Boolean))].map(id => new ObjectId(id));

                // Fetch users to map employeeId → name
                const users = await userCollection.find({ _id: { $in: userIds } }).toArray();

                const userMap = {};
                users.forEach(u => {
                    userMap[u._id.toString()] = u.name;
                });

                // Enrich payments with employeeName and paymentDate
                const enriched = payments.map(p => ({
                    ...p,
                    employeeName: userMap[p.employeeId] || "Unknown",
                    paymentDate: p.status === "paid" ? p.paymentDate || new Date().toISOString().split("T")[0] : null,
                }));

                res.send(enriched);
            } catch (err) {
                console.error("Failed to get payments:", err);
                res.status(500).send({ message: "Error fetching payments" });
            }
        });


        // PATCH: Mark a payment as paid (for admin)
        app.patch("/payments/:id", async (req, res) => {
            const { id } = req.params;
            const paymentDate = new Date().toISOString().split("T")[0];

            try {
                // Find the payment document first
                const payment = await paymentCollection.findOne({ _id: new ObjectId(id) });
                if (!payment) {
                    return res.status(404).send({ message: "Payment not found" });
                }

                // Check if already paid
                if (payment.status === "paid") {
                    return res.status(400).send({ message: "Payment is already marked as paid" });
                }

                // Check if a payment for this employee, month, and year is already paid
                const duplicate = await paymentCollection.findOne({
                    employeeId: payment.employeeId,
                    month: payment.month,
                    year: payment.year,
                    status: "paid",
                });

                if (duplicate) {
                    return res.status(400).send({
                        message: `Payment for employee already made for ${payment.month} ${payment.year}`,
                    });
                }

                // If no duplicate, update payment to paid
                const result = await paymentCollection.updateOne(
                    { _id: new ObjectId(id) },
                    { $set: { status: "paid", paymentDate } }
                );

                if (result.modifiedCount > 0) {
                    res.send({ success: true, paymentDate });
                } else {
                    res.status(500).send({ message: "Failed to update payment status" });
                }
            } catch (error) {
                console.error("Payment update failed:", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });


        // --- SALARY CHART ---

        // GET: Salary chart data for /details/:slug
        app.get("/salary-chart/:slug", async (req, res) => {
            try {
                const slug = req.params.slug;
                const history = await paymentCollection.find({ employeeSlug: slug }).toArray();

                const sorted = history.sort((a, b) => {
                    const ay = parseInt(a.year), am = parseInt(a.month);
                    const by = parseInt(b.year), bm = parseInt(b.month);
                    return ay === by ? am - bm : ay - by;
                });

                res.send(sorted);
            } catch (err) {
                console.error("Error fetching salary chart data:", err);
                res.status(500).send({ message: "Failed to get salary data" });
            }
        });

     

        app.post("/create-payment-intent", async (req, res) => {
            const amountInCents = req.body.amountInCents;
            try {
                const paymentIntent = await stripe.paymentIntents.create({
                    amount: amountInCents, // amount in cents
                    currency: "usd",
                    payment_method_types: ["card"],
                });

                res.send({ clientSecret: paymentIntent.client_secret });
            } catch (error) {
                console.error("Stripe error:", error.message);
                res.status(500).json({ error: "Failed to create payment intent" });
            }
        });

        app.get("/users/:email/role", async (req, res) => {
            const email = req.params.email;

            if (!email) {
                return res.status(400).send({ message: "Email is required" });
            }

            try {
                const user = await userCollection.findOne({
                    email: { $regex: new RegExp(`^${email}$`, "i") }, // case-insensitive match
                });

                if (!user) {
                    return res.status(404).send({ message: "User not found" });
                }

                res.send({ role: user.role || "employee" }); // fallback role
            } catch (error) {
                console.error("Error fetching user role:", error);
                res.status(500).send({ message: "Server error" });
            }
        });




        // Confirm MongoDB connection
        await client.db("admin").command({ ping: 1 });
        console.log("✅ Connected to MongoDB");
    } catch (err) {
        console.error("❌ MongoDB connection failed:", err);
    }
}
run();

// Root route
app.get("/", (req, res) => {
    res.send("Employee Management Backend is running 🚀");
});

// Start server
app.listen(port, () => {
    console.log(`🚀 Server running on http://localhost:${port}`);
});
