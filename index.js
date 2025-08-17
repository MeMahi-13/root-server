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
        // await client.connect();

        const db = client.db("root"); // Make sure your DB is named 'root'
        const userCollection = db.collection("users");
        const workCollection = db.collection("work");
        const paymentCollection = db.collection("payments");
        const messageCollection = db.collection("messages");
        const serviceCollection = db.collection("services");


        app.get("/all-services", async (req, res) => {
            const services = await serviceCollection.find().toArray();
            res.send(services);
        });


        // GET /contact-messages
        app.get("/contact-messages", async (req, res) => {
            try {
                const messages = await messageCollection.find().sort({ date: -1 }).toArray();
                res.send(messages);
            } catch (error) {
                console.error("Error fetching contact messages:", error);
                res.status(500).json({ success: false, error: "Failed to fetch messages" });
            }
        });
        // POST /contact-messages - Save message from public form
        app.post("/contact-messages", async (req, res) => {
            try {
                const message = req.body;
                message.date = new Date(); // Automatically set submission time

                const result = await messageCollection.insertOne(message);
                res.status(200).json({ success: true, insertedId: result.insertedId });
            } catch (error) {
                console.error("Error saving contact message:", error);
                res.status(500).json({ success: false, error: "Failed to save message" });
            }
        });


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

        // GET /payments/user?email=abc@example.com




        // GET: All payment requests with employee name (for admin payroll page)
        app.get("/payments", async (req, res) => {
            try {
                const { email, status, page = 1, limit = 10 } = req.query;

                const query = {};
                if (email) query.email = email.toLowerCase();
                if (status) query.status = status;

                const skip = (parseInt(page) - 1) * parseInt(limit);

                // Fetch payments matching query with pagination
                const payments = await paymentCollection
                    .find(query)
                    .sort({ paymentDate: 1 })
                    .skip(skip)
                    .limit(parseInt(limit))
                    .toArray();

                // Extract unique emails from payments
                const emails = [...new Set(payments.map(p => p.email).filter(Boolean))];

                // Fetch users by email
                const users = await userCollection.find({ email: { $in: emails } }).toArray();

                // Map emails to user names
                const emailToName = {};
                users.forEach(user => {
                    emailToName[user.email.toLowerCase()] = user.name || "Unknown";
                });

                // Attach employeeName to each payment
                const paymentsWithNames = payments.map(p => ({
                    ...p,
                    employeeName: emailToName[p.email.toLowerCase()] || "Unknown",
                }));

                const total = await paymentCollection.countDocuments(query);

                res.send({ payments: paymentsWithNames, total });
            } catch (err) {
                console.error("Error fetching payments with employee names:", err);
                res.status(500).send({ message: "Internal server error" });
            }
        });



        app.get("/payments/user/byEmployeeId", async (req, res) => {
            const { employeeId } = req.query;
            if (!employeeId) return res.status(400).json({ error: "employeeId is required" });

            try {
                const payments = await paymentCollection.find({
                    employeeId: employeeId,  // string match
                    status: "paid"
                }).toArray();

                res.json({ payments });
            } catch (error) {
                console.error("Error fetching payments by employeeId:", error);
                res.status(500).json({ error: "Internal server error" });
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

        // GET single employee salary history (paid only)
        app.get("/salary-chart/:slug", async (req, res) => {
            const slug = decodeURIComponent(req.params.slug);
            const history = await paymentCollection
                .find({ email: slug.toLowerCase(), status: "paid" }) // NOTE: email is slug
                .toArray();

            // Sort by year/month (optional but useful)
            const sorted = history.sort((a, b) => {
                const ay = parseInt(a.year), am = parseInt(a.month);
                const by = parseInt(b.year), bm = parseInt(b.month);
                return ay === by ? am - bm : ay - by;
            });

            res.send(sorted);
        });



        // GET user by email
        app.get("/users/email/:email", async (req, res) => {
            try {
                const email = decodeURIComponent(req.params.email);
                const user = await userCollection.findOne({ email: { $regex: `^${email}$`, $options: "i" } });

                if (!user) return res.status(404).send({ message: "User not found" });

                res.send(user);
            } catch (err) {
                console.error("Error fetching user by email:", err);
                res.status(500).send({ message: "Server error" });
            }
        });



        app.patch("/users/:id", async (req, res) => {
            const { id } = req.params;
            const { role } = req.body;

            if (!role) return res.status(400).send({ message: "Role is required" });

            const filter = { _id: new ObjectId(id) };
            const update = { $set: { role } };

            try {
                const result = await userCollection.updateOne(filter, update);
                console.log("Matched:", result.matchedCount, "Modified:", result.modifiedCount);
                res.send({
                    matchedCount: result.matchedCount,
                    modifiedCount: result.modifiedCount
                });
            } catch (err) {
                console.error("Error promoting user:", err);
                res.status(500).send({ message: "Internal server error" });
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
        // await client.db("admin").command({ ping: 1 });
        // console.log("✅ Connected to MongoDB");
    } catch (err) {
        // console.error("❌ MongoDB connection failed:", err);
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
