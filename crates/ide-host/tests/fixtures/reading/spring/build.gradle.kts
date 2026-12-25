plugins {
    id("org.springframework.boot") version "3.4.0"
}

dependencies {
    implementation("com.trattoria:contracts:4.2.0")
    implementation(project(":shared"))
}
