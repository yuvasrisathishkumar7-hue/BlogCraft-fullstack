# WEEK 2: PLANNING – WIREFRAMES, ERD-LITE AND API PLAN

## STEP 1: APPLICATION PAGE IDENTIFICATION AND REQUIREMENTS

BlogCraft is a full-stack blogging platform consisting of five main application pages. Each page is designed to provide the necessary features for user authentication, blog creation, content publishing and post management.

### 1. Home Page (Post List)

The Home page serves as the main interface where users can browse and discover published blog articles.

**Main Elements and Requirements:**

- **Navigation Bar** – Displays the application logo and links to different sections.
- **Search Bar** – Allows users to find blog posts using keywords.
- **Blog Cards** – Displays blog titles, featured images and short descriptions.
- **Author Details** – Shows the name of the person who created the blog.
- **Published Date** – Displays the date on which the article was published.
- **Read More Option** – Allows users to open and read the complete article.
- **Post Listing** – Displays only published blog posts to visitors.

### 2. Post Detail Page

The Post Detail page provides complete information about an individual blog selected from the Home page.

**Main Elements and Requirements:**

- **Blog Title** – Displays the heading of the selected article.
- **Featured Image** – Shows the main image associated with the blog.
- **Author Information** – Displays the author's name.
- **Published Date** – Indicates when the blog was published.
- **Article Content** – Presents the complete text of the selected blog.
- **Post Identification** – Retrieves the correct article using its unique post ID.
- **Back Navigation** – Allows users to return to the Home page.

### 3. Editor Page (Write)

The Editor page provides a writing interface where registered users can create, modify and publish their blog articles.

**Main Elements and Requirements:**

- **Title Input** – Allows users to enter the blog heading.
- **Content Editor** – Provides a text area for writing blog content.
- **Formatting Toolbar** – Supports text formatting options such as Bold, Italic, Headings and Lists.
- **Image Upload** – Allows users to add relevant images to their articles.
- **Preview Option** – Displays the blog content before publishing.
- **Save Draft** – Stores unfinished articles without making them publicly available.
- **Publish Option** – Publishes completed articles for readers.
- **Edit Functionality** – Allows users to modify their previously created posts.

### 4. My Posts Page

The My Posts page provides a personal dashboard where logged-in users can view and manage their own blog articles.

**Main Elements and Requirements:**

- **My Articles** – Displays the blog posts created by the logged-in user.
- **Published Posts** – Lists articles that are available to readers.
- **Draft Posts** – Displays saved articles that are not yet published.
- **Edit Option** – Allows users to update existing blog content.
- **Delete Option** – Allows users to remove unwanted articles.
- **View Option** – Opens the selected published article.
- **Access Control** – Restricts post management operations to the respective post owner.

### 5. Login / Register Page

The Login / Register page provides user account creation and authentication facilities to access the blogging platform.

**Registration Section:**

- **Name Field** – Collects the user's full name.
- **Email Field** – Accepts a valid email address with validation.
- **Password Field** – Allows users to create a secure password.
- **Confirm Password** – Verifies that both password entries match.
- **Register Button** – Creates a new user account after successful validation.

**Login Section:**

- **Email Field** – Accepts the registered email address.
- **Password Field** – Collects the user's account password.
- **Login Button** – Verifies the user's credentials and provides access to the account.
- **Forgot Password** – Provides an option to recover account access, if implemented.
- **Input Validation** – Displays appropriate messages for invalid email addresses or incorrect login details.

### STEP 1 OUTCOME

The five main application pages and their functional requirements have been identified. These requirements establish the basic structure of the BlogCraft application and will be used as the reference for designing page wireframes, database relationships and API endpoints in the upcoming planning steps.