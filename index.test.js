const request = require("supertest");
const bcrypt = require("bcryptjs");

// The routes are tested without a database: every db function is replaced by a
// Jest mock so that `npm test` also works when PostgreSQL is not running.
jest.mock("./db.js");

const app = require("./index");
const db = require("./db.js");

const hashedPassword = bcrypt.hashSync("correct-password", 10);

const csrfFrom = (html) => {
    const match = html.match(/name="_csrf" value="([^"]*)"/);
    if (!match) {
        throw new Error("No CSRF token found in response");
    }
    return match[1];
};

const agent = () => request.agent(app);

const registerUser = async (browser, user = {}) => {
    const page = await browser.get("/register");
    return browser
        .post("/register")
        .type("form")
        .send({
            first: "Ada",
            last: "Lovelace",
            email: "ada@example.com",
            password: "correct-password",
            _csrf: csrfFrom(page.text),
            ...user,
        });
};

beforeEach(() => {
    jest.resetAllMocks();

    // The routes log successful database writes and handled errors. Keep the
    // Jest output readable; a failing assertion still shows Jest's own report.
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});

    db.addUser.mockResolvedValue({ rows: [{ id: 1 }] });
    db.addProfile.mockResolvedValue({ rows: [{ id: 10 }] });
    db.addSignee.mockResolvedValue({ rows: [{ id: 20 }] });
    db.getCurrentFirstNameById.mockResolvedValue({ first: "Ada" });
    db.getNumberOfSignees.mockResolvedValue("1");
    db.getCurrentSignatureById.mockResolvedValue(
        "data:image/png;base64,AAAA"
    );
    db.getFullInfoOfSignees.mockResolvedValue([
        {
            first: "Ada",
            last: "Lovelace",
            age: 36,
            city: "London",
            url: "https://example.com",
        },
    ]);
    db.getCityOfSignee.mockResolvedValue([
        {
            first: "Ada",
            last: "Lovelace",
            age: 36,
            city: "london",
            url: null,
        },
    ]);
    db.getInfoForUpdate.mockResolvedValue({
        first: "Ada",
        last: "Lovelace",
        email: "ada@example.com",
        age: 36,
        city: "London",
        url: "https://example.com",
    });
    db.updateFirstLastEmail.mockResolvedValue({});
    db.updateWithPassword.mockResolvedValue({});
    db.upsertProfile.mockResolvedValue({});
    db.deleteSignature.mockResolvedValue({});
});

describe("public routes", () => {
    test("GET / redirects to /register", async () => {
        const res = await agent().get("/");

        expect(res.status).toBe(302);
        expect(res.headers.location).toBe("/register");
    });

    test("GET /register renders the registration form with a CSRF token", async () => {
        const res = await agent().get("/register");

        expect(res.status).toBe(200);
        expect(res.text).toContain("First name");
        expect(res.text).toContain('name="_csrf"');
        expect(csrfFrom(res.text)).not.toBe("");
    });

    test("Helmet allows the jQuery CDN and local HTTP development", async () => {
        const res = await agent().get("/register");
        const csp = res.headers["content-security-policy"];

        expect(csp).toContain(
            "script-src 'self' https://code.jquery.com"
        );
        expect(csp).not.toContain("upgrade-insecure-requests");
    });

    test("GET /login renders the login form", async () => {
        const res = await agent().get("/login");

        expect(res.status).toBe(200);
        expect(res.text).toContain("Email");
        expect(res.text).toContain("Password");
        expect(res.text).toContain('name="_csrf"');
    });

    test.each([
        "/profile",
        "/profile/edit",
        "/petition",
        "/petitiontext",
        "/thanks",
        "/signers",
        "/signers/London",
    ])("GET %s redirects to /register without a session", async (path) => {
        const res = await agent().get(path);

        expect(res.status).toBe(302);
        expect(res.headers.location).toBe("/register");
    });

    test("GET /logout clears the session and redirects to /login", async () => {
        const res = await agent().get("/logout");

        expect(res.status).toBe(302);
        expect(res.headers.location).toBe("/login");
    });

    test("unknown routes return 404", async () => {
        const res = await agent().get("/this-route-does-not-exist");

        expect(res.status).toBe(404);
        expect(res.text).toBe("sorry can't find that, 404");
    });
});

describe("CSRF protection", () => {
    test("POST /register without a token returns 403", async () => {
        const res = await agent().post("/register").type("form").send({
            first: "Ada",
            last: "Lovelace",
            email: "ada@example.com",
            password: "correct-password",
        });

        expect(res.status).toBe(403);
        expect(res.text).toContain("Invalid CSRF token");
        expect(db.addUser).not.toHaveBeenCalled();
    });

    test("POST /register with an invalid token returns 403", async () => {
        const res = await agent().post("/register").type("form").send({
            first: "Ada",
            last: "Lovelace",
            email: "ada@example.com",
            password: "correct-password",
            _csrf: "not-a-real-token",
        });

        expect(res.status).toBe(403);
        expect(db.addUser).not.toHaveBeenCalled();
    });
});

describe("registration, profile and signing flow", () => {
    test("a new user can register, complete a profile and sign", async () => {
        const browser = agent();

        const registerPage = await browser.get("/register");
        const registerRes = await browser
            .post("/register")
            .type("form")
            .send({
                first: "Ada",
                last: "Lovelace",
                email: "ada@example.com",
                password: "correct-password",
                _csrf: csrfFrom(registerPage.text),
            });

        expect(registerRes.status).toBe(302);
        expect(registerRes.headers.location).toBe("/profile");
        expect(db.addUser).toHaveBeenCalledWith(
            "Ada",
            "Lovelace",
            "ada@example.com",
            expect.stringMatching(/^\$2/)
        );

        const profilePage = await browser.get("/profile");
        expect(profilePage.status).toBe(200);
        expect(profilePage.text).toContain(
            "Tell us a little bit about yourself"
        );

        const profileRes = await browser
            .post("/profile")
            .type("form")
            .send({
                age: "36",
                city: "London",
                url: "https://example.com",
                _csrf: csrfFrom(profilePage.text),
            });

        expect(profileRes.status).toBe(302);
        expect(profileRes.headers.location).toBe("/petition");
        expect(db.addProfile).toHaveBeenCalledWith(
            "36",
            "London",
            "https://example.com",
            1
        );

        const petitionPage = await browser.get("/petition");
        expect(petitionPage.status).toBe(200);
        expect(petitionPage.text).toContain("Sign here to support our cause");

        const signRes = await browser
            .post("/petition")
            .type("form")
            .send({
                signature: "data:image/png;base64,AAAA",
                _csrf: csrfFrom(petitionPage.text),
            });

        expect(signRes.status).toBe(302);
        expect(signRes.headers.location).toBe("/thanks");
        expect(db.addSignee).toHaveBeenCalledWith(
            "data:image/png;base64,AAAA",
            1
        );

        const thanksPage = await browser.get("/thanks");
        expect(thanksPage.status).toBe(200);
        expect(thanksPage.text).toContain(
            "Ada, thank you for joining the cause against algorithmic bias!"
        );
        expect(thanksPage.text).toContain("1 people have signed so far.");

        const petitionText = await browser.get("/petitiontext");
        expect(petitionText.status).toBe(200);

        const signersPage = await browser.get("/signers");
        expect(signersPage.status).toBe(200);
        expect(signersPage.text).toContain("Ada Lovelace");
        expect(signersPage.text).toContain("London");

        const cityPage = await browser.get("/signers/London");
        expect(cityPage.status).toBe(200);
        expect(cityPage.text).toContain("LONDON");
        expect(db.getCityOfSignee).toHaveBeenCalledWith("London");

        // A user who already signed is sent from /petition to /thanks.
        const petitionRedirect = await browser.get("/petition");
        expect(petitionRedirect.status).toBe(302);
        expect(petitionRedirect.headers.location).toBe("/thanks");

        const deleteRes = await browser
            .post("/thanks/delete")
            .type("form")
            .send({ _csrf: csrfFrom(thanksPage.text) });

        expect(deleteRes.status).toBe(302);
        expect(deleteRes.headers.location).toBe("/petition");
        expect(db.deleteSignature).toHaveBeenCalledWith(1);

        // With the signature deleted the petition form is available again.
        const petitionAfterDelete = await browser.get("/petition");
        expect(petitionAfterDelete.status).toBe(200);
    });

    test("POST /register with missing fields re-renders the form with an error", async () => {
        const browser = agent();
        const page = await browser.get("/register");

        const res = await browser
            .post("/register")
            .type("form")
            .send({
                first: "",
                last: "",
                email: "",
                password: "",
                _csrf: csrfFrom(page.text),
            });

        expect(res.status).toBe(200);
        expect(res.text).toContain(
            "Something went wrong. Please fill out all 4 fields."
        );
        expect(db.addUser).not.toHaveBeenCalled();
    });

    test("POST /register handles an email that is already in use", async () => {
        db.addUser.mockRejectedValueOnce(new Error("duplicate key"));
        const browser = agent();

        const res = await registerUser(browser);

        expect(res.status).toBe(200);
        expect(res.text).toContain(
            "Something went wrong. Please fill out all 4 fields."
        );
    });

    test("POST /profile rejects a url without http:// or https://", async () => {
        const browser = agent();
        await registerUser(browser);

        const profilePage = await browser.get("/profile");
        const res = await browser
            .post("/profile")
            .type("form")
            .send({
                age: "36",
                city: "London",
                url: "javascript:alert(1)",
                _csrf: csrfFrom(profilePage.text),
            });

        expect(res.status).toBe(200);
        expect(res.text).toContain("Your url looks suspicious");
        expect(db.addProfile).not.toHaveBeenCalled();
    });

    test("POST /petition without a signature asks the user to sign again", async () => {
        const browser = agent();
        await registerUser(browser);

        const profilePage = await browser.get("/profile");
        await browser
            .post("/profile")
            .type("form")
            .send({
                age: "36",
                city: "London",
                url: "https://example.com",
                _csrf: csrfFrom(profilePage.text),
            });

        const petitionPage = await browser.get("/petition");
        const res = await browser
            .post("/petition")
            .type("form")
            .send({
                signature: "",
                _csrf: csrfFrom(petitionPage.text),
            });

        expect(res.status).toBe(200);
        expect(res.text).toContain("Something went wrong. Please sign.");
        expect(db.addSignee).not.toHaveBeenCalled();
    });
});

describe("profile editing", () => {
    test("GET /profile/edit renders the current values", async () => {
        const browser = agent();
        await registerUser(browser);

        const res = await browser.get("/profile/edit");

        expect(res.status).toBe(200);
        expect(res.text).toContain('value="Ada"');
        expect(res.text).toContain('value="ada@example.com"');
        expect(db.getInfoForUpdate).toHaveBeenCalledWith(1);
    });

    test("POST /profile/edit updates details without a new password", async () => {
        const browser = agent();
        await registerUser(browser);

        const editPage = await browser.get("/profile/edit");
        const res = await browser
            .post("/profile/edit")
            .type("form")
            .send({
                first: "Ada",
                last: "Lovelace",
                email: "ada@example.com",
                password: "",
                age: "36",
                city: "London",
                url: "https://example.com",
                _csrf: csrfFrom(editPage.text),
            });

        expect(res.status).toBe(200);
        expect(res.text).toContain("Your profile is updated.");
        expect(db.updateFirstLastEmail).toHaveBeenCalledWith(
            "Ada",
            "Lovelace",
            "ada@example.com",
            1
        );
        expect(db.updateWithPassword).not.toHaveBeenCalled();
        expect(db.upsertProfile).toHaveBeenCalledWith(
            "36",
            "London",
            "https://example.com",
            1
        );
    });

    test("POST /profile/edit hashes a new password", async () => {
        const browser = agent();
        await registerUser(browser);

        const editPage = await browser.get("/profile/edit");
        const res = await browser
            .post("/profile/edit")
            .type("form")
            .send({
                first: "Ada",
                last: "Lovelace",
                email: "ada@example.com",
                password: "a-new-password",
                age: "36",
                city: "London",
                url: "https://example.com",
                _csrf: csrfFrom(editPage.text),
            });

        expect(res.status).toBe(200);
        expect(res.text).toContain("Your profile is updated.");
        expect(db.updateWithPassword).toHaveBeenCalledWith(
            "Ada",
            "Lovelace",
            "ada@example.com",
            expect.stringMatching(/^\$2/),
            1
        );
    });

    test("POST /profile/edit rejects a url without http:// or https://", async () => {
        const browser = agent();
        await registerUser(browser);

        const editPage = await browser.get("/profile/edit");
        const res = await browser
            .post("/profile/edit")
            .type("form")
            .send({
                first: "Ada",
                last: "Lovelace",
                email: "ada@example.com",
                password: "",
                age: "36",
                city: "London",
                url: "javascript:alert(1)",
                _csrf: csrfFrom(editPage.text),
            });

        expect(res.status).toBe(200);
        expect(res.text).toContain("Your url looks suspicious");
        expect(db.updateFirstLastEmail).not.toHaveBeenCalled();
    });
});

describe("login", () => {
    test("rejects a wrong password", async () => {
        db.getHashByEmail.mockResolvedValue({
            id: 42,
            password: hashedPassword,
        });
        const browser = agent();
        const loginPage = await browser.get("/login");

        const res = await browser
            .post("/login")
            .type("form")
            .send({
                email: "ada@example.com",
                password: "wrong-password",
                _csrf: csrfFrom(loginPage.text),
            });

        expect(res.status).toBe(200);
        expect(res.text).toContain(
            "Your password does not match your email-address."
        );
        expect(db.hasUserSigned).not.toHaveBeenCalled();
    });

    test("logs in an unsigned user and redirects to /petition", async () => {
        db.getHashByEmail.mockResolvedValue({
            id: 42,
            password: hashedPassword,
        });
        db.hasUserSigned.mockResolvedValue({ rows: [] });
        const browser = agent();
        const loginPage = await browser.get("/login");

        const res = await browser
            .post("/login")
            .type("form")
            .send({
                email: "ada@example.com",
                password: "correct-password",
                _csrf: csrfFrom(loginPage.text),
            });

        expect(res.status).toBe(302);
        expect(res.headers.location).toBe("/petition");
        expect(db.hasUserSigned).toHaveBeenCalledWith(42);

        const petitionPage = await browser.get("/petition");
        expect(petitionPage.status).toBe(200);
    });

    test("logs in a user who already signed and redirects to /thanks", async () => {
        db.getHashByEmail.mockResolvedValue({
            id: 42,
            password: hashedPassword,
        });
        db.hasUserSigned.mockResolvedValue({ rows: [{ id: 20 }] });
        const browser = agent();
        const loginPage = await browser.get("/login");

        const res = await browser
            .post("/login")
            .type("form")
            .send({
                email: "ada@example.com",
                password: "correct-password",
                _csrf: csrfFrom(loginPage.text),
            });

        expect(res.status).toBe(302);
        expect(res.headers.location).toBe("/thanks");

        const thanksPage = await browser.get("/thanks");
        expect(thanksPage.status).toBe(200);
    });

    test("renders an error when the email is unknown", async () => {
        db.getHashByEmail.mockRejectedValue(new Error("no rows"));
        const browser = agent();
        const loginPage = await browser.get("/login");

        const res = await browser
            .post("/login")
            .type("form")
            .send({
                email: "unknown@example.com",
                password: "correct-password",
                _csrf: csrfFrom(loginPage.text),
            });

        expect(res.status).toBe(200);
        expect(res.text).toContain("Something went wrong.");
    });

    test("a logged-in user is redirected away from /login and /register", async () => {
        const browser = agent();
        await registerUser(browser);

        const loginRes = await browser.get("/login");
        expect(loginRes.status).toBe(302);
        expect(loginRes.headers.location).toBe("/petition");

        const registerRes = await browser.get("/register");
        expect(registerRes.status).toBe(302);
        expect(registerRes.headers.location).toBe("/petition");
    });
});
